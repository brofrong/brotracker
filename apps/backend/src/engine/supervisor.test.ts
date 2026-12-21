import { describe, expect, test } from "bun:test";

import {
	backoffMs,
	type ChildHandle,
	createSupervisor,
	rqbitArgs,
	type SupervisorDeps,
} from "./supervisor";

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((r) => {
		resolve = r;
	});
	return { promise, resolve };
}

/**
 * Records every delay `sleep` was asked for. `250`ms (the ready-poll interval) resolves right
 * away so tests don't have to hand-crank 60 polls; everything else (backoff) stays pending until
 * `resolveNextBackoff` is called, so a test can pause the supervisor mid-backoff.
 */
function fakeSleep() {
	const calls: number[] = [];
	const pendingBackoff: Array<() => void> = [];
	const sleep = (ms: number) => {
		calls.push(ms);
		if (ms === 250) {
			return Promise.resolve();
		}
		return new Promise<void>((resolve) => {
			pendingBackoff.push(resolve);
		});
	};
	return {
		sleep,
		calls,
		backoffCalls: () => calls.filter((ms) => ms !== 250),
		resolveNextBackoff: () => pendingBackoff.shift()?.(),
	};
}

function fakeLog() {
	return {
		info: () => {},
		warn: () => {},
		error: () => {},
	};
}

function emptyLines(): AsyncIterable<string> {
	return {
		async *[Symbol.asyncIterator]() {},
	};
}

/** A controllable fake `ChildHandle`: `exit(code)` resolves `exited`, `kill()` is recorded. */
function fakeChild() {
	const { promise, resolve } = deferred<number>();
	const state = { killed: false };
	const handle: ChildHandle = {
		exited: promise,
		kill: () => {
			state.killed = true;
		},
		lines: emptyLines(),
	};
	return { handle, exit: resolve, state };
}

/** Flushes pending microtasks so fake-promise chains (no real timers) settle before assertions. */
async function flush(times = 30) {
	for (let i = 0; i < times; i++) {
		await Promise.resolve();
	}
}

describe("backoffMs", () => {
	test("doubles from 1s, capped at 60s", () => {
		expect([0, 1, 2, 3, 4, 5, 6, 7].map(backoffMs)).toEqual([
			1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000,
		]);
	});
});

describe("rqbitArgs", () => {
	test("global flags before server start, persistence under stateDir/session", () => {
		expect(
			rqbitArgs({
				apiPort: 3030,
				listenPort: 6881,
				stateDir: "/data/rqbit",
				downloadsDir: "/downloads",
			}),
		).toEqual([
			"--http-api-listen-addr",
			"127.0.0.1:3030",
			"--listen-port",
			"6881",
			"--disable-upnp-port-forward",
			"server",
			"start",
			"--persistence-location",
			"/data/rqbit/session",
			"/downloads",
		]);
	});
});

describe("createSupervisor", () => {
	test("missing binary: unavailable, spawn never called, backs off, stop() ends it without a respawn", async () => {
		const sleep = fakeSleep();
		const spawnCalls: Array<[string, string[]]> = [];
		const deps: SupervisorDeps = {
			binPath: "/usr/local/bin/rqbit",
			args: ["--foo"],
			spawn: (bin, args) => {
				spawnCalls.push([bin, args]);
				return fakeChild().handle;
			},
			binExists: async () => false,
			ping: async () => true,
			onReady: async () => {},
			sleep: sleep.sleep,
			log: fakeLog(),
		};
		const supervisor = createSupervisor(deps);

		supervisor.start();
		await flush();
		expect(supervisor.status()).toEqual({
			state: "unavailable",
			error: "rqbit binary not found: /usr/local/bin/rqbit",
		});
		expect(sleep.calls).toEqual([1000]);

		sleep.resolveNextBackoff();
		await flush();
		expect(sleep.calls).toEqual([1000, 2000]);

		const stopping = supervisor.stop();
		sleep.resolveNextBackoff();
		await stopping;

		expect(spawnCalls).toEqual([]);
		expect(supervisor.status().state).toBe("unavailable");
	});

	test("healthy start: starting -> ready, onReady called once", async () => {
		const sleep = fakeSleep();
		const child = fakeChild();
		let onReadyCalls = 0;
		const statuses: string[] = [];
		const deps: SupervisorDeps = {
			binPath: "/usr/local/bin/rqbit",
			args: [],
			spawn: () => child.handle,
			binExists: async () => true,
			ping: async () => true,
			onReady: async () => {
				onReadyCalls += 1;
			},
			sleep: sleep.sleep,
			log: fakeLog(),
		};
		const supervisor = createSupervisor(deps);
		supervisor.onStatusChange((s) => statuses.push(s.state));

		supervisor.start();
		await flush();

		expect(statuses).toEqual(["starting", "ready"]);
		expect(supervisor.status()).toEqual({ state: "ready", error: null });
		expect(onReadyCalls).toBe(1);
	});

	test("child exits: unavailable, respawns after sleep(1000), onReady called again", async () => {
		const sleep = fakeSleep();
		const children = [fakeChild(), fakeChild()];
		let spawnCount = 0;
		let onReadyCalls = 0;
		const deps: SupervisorDeps = {
			binPath: "/usr/local/bin/rqbit",
			args: [],
			spawn: () => {
				const child = children[spawnCount];
				spawnCount += 1;
				return child!.handle;
			},
			binExists: async () => true,
			ping: async () => true,
			onReady: async () => {
				onReadyCalls += 1;
			},
			sleep: sleep.sleep,
			log: fakeLog(),
		};
		const supervisor = createSupervisor(deps);

		supervisor.start();
		await flush();
		expect(supervisor.status().state).toBe("ready");
		expect(onReadyCalls).toBe(1);

		children[0]!.exit(1);
		await flush();
		expect(supervisor.status()).toEqual({
			state: "unavailable",
			error: "rqbit exited with code 1",
		});
		expect(sleep.calls).toEqual([1000]);

		sleep.resolveNextBackoff();
		await flush();

		expect(spawnCount).toBe(2);
		expect(supervisor.status()).toEqual({ state: "ready", error: null });
		expect(onReadyCalls).toBe(2);
	});

	test("onReady throwing still leaves status ready, and logs the error", async () => {
		const sleep = fakeSleep();
		const child = fakeChild();
		const errors: Array<{ o: object; m: string }> = [];
		const deps: SupervisorDeps = {
			binPath: "/usr/local/bin/rqbit",
			args: [],
			spawn: () => child.handle,
			binExists: async () => true,
			ping: async () => true,
			onReady: async () => {
				throw new Error("limits failed");
			},
			sleep: sleep.sleep,
			log: {
				info: () => {},
				warn: () => {},
				error: (o, m) => errors.push({ o, m }),
			},
		};
		const supervisor = createSupervisor(deps);

		supervisor.start();
		await flush();

		expect(supervisor.status()).toEqual({ state: "ready", error: null });
		expect(errors.length).toBe(1);
	});

	test("ping never answers within 15s: kills the child, goes unavailable, backs off", async () => {
		const sleep = fakeSleep();
		const child = fakeChild();
		const deps: SupervisorDeps = {
			binPath: "/usr/local/bin/rqbit",
			args: [],
			spawn: () => child.handle,
			binExists: async () => true,
			ping: async () => false,
			onReady: async () => {},
			sleep: sleep.sleep,
			log: fakeLog(),
		};
		const supervisor = createSupervisor(deps);

		supervisor.start();
		await flush(400);

		expect(child.state.killed).toBe(true);
		expect(supervisor.status().state).toBe("unavailable");
		expect(sleep.backoffCalls()).toEqual([1000]);
	});

	test("stop() kills a running child and no further spawn happens", async () => {
		const sleep = fakeSleep();
		const child = fakeChild();
		let spawnCount = 0;
		const deps: SupervisorDeps = {
			binPath: "/usr/local/bin/rqbit",
			args: [],
			spawn: () => {
				spawnCount += 1;
				return child.handle;
			},
			binExists: async () => true,
			ping: async () => true,
			onReady: async () => {},
			sleep: sleep.sleep,
			log: fakeLog(),
		};
		const supervisor = createSupervisor(deps);

		supervisor.start();
		await flush();
		expect(supervisor.status().state).toBe("ready");
		expect(spawnCount).toBe(1);

		const stopping = supervisor.stop();
		child.exit(0); // simulate the OS finishing the process after kill()
		await stopping;

		expect(child.state.killed).toBe(true);
		expect(spawnCount).toBe(1);
	});
});
