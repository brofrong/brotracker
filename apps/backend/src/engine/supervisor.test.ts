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

/** A controllable fake `ChildHandle`: `exit(code)` resolves `exited` by hand, `kill()` is recorded. */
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

/** Flushes a fixed number of pending microtasks (no real timers) so fake-promise chains settle. */
async function flush(times = 50) {
	for (let i = 0; i < times; i++) {
		await Promise.resolve();
	}
}

/** Flushes microtasks until `predicate` is true or `maxTicks` is hit — robust to how many hops a chain needs. */
async function flushUntil(predicate: () => boolean, maxTicks = 20_000) {
	for (let i = 0; i < maxTicks && !predicate(); i++) {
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
			"--concurrent-init-limit",
			"1",
			"server",
			"start",
			"--fastresume",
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

	test("healthy start: starting -> ready, onReady called once, logs rqbit ready", async () => {
		const sleep = fakeSleep();
		const child = fakeChild();
		let onReadyCalls = 0;
		const statuses: string[] = [];
		const infoCalls: Array<{ o: object; m: string }> = [];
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
			log: {
				info: (o, m) => infoCalls.push({ o, m }),
				warn: () => {},
				error: () => {},
			},
		};
		const supervisor = createSupervisor(deps);
		supervisor.onStatusChange((s) => statuses.push(s.state));

		supervisor.start();
		await flushUntil(() => supervisor.status().state === "ready");

		expect(statuses).toEqual(["starting", "ready"]);
		expect(supervisor.status()).toEqual({ state: "ready", error: null });
		expect(onReadyCalls).toBe(1);
		expect(
			infoCalls.some(
				(c) =>
					c.m === "rqbit ready" &&
					(c.o as { engine: string }).engine === "rqbit",
			),
		).toBe(true);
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
		await flushUntil(() => supervisor.status().state === "ready");
		expect(onReadyCalls).toBe(1);

		children[0]!.exit(1);
		await flushUntil(() => supervisor.status().state === "unavailable");
		expect(supervisor.status()).toEqual({
			state: "unavailable",
			error: "rqbit exited with code 1",
		});
		expect(sleep.calls).toEqual([1000]);

		sleep.resolveNextBackoff();
		await flushUntil(() => spawnCount >= 2);

		expect(spawnCount).toBe(2);
		await flushUntil(() => supervisor.status().state === "ready");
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
		await flushUntil(() => supervisor.status().state === "ready");

		expect(supervisor.status()).toEqual({ state: "ready", error: null });
		expect(errors.length).toBe(1);
	});

	test("a slow start is not killed: rqbit answers only after it has restored every torrent", async () => {
		const sleep = fakeSleep();
		const child = fakeChild();
		let pings = 0;
		const supervisor = createSupervisor({
			binPath: "/usr/local/bin/rqbit",
			args: [],
			spawn: () => child.handle,
			binExists: async () => true,
			// 5 minutes of polling every 250ms.
			ping: async () => ++pings > 1200,
			onReady: async () => {},
			sleep: sleep.sleep,
			log: fakeLog(),
		});

		supervisor.start();
		await flushUntil(() => supervisor.status().state !== "starting");

		expect(supervisor.status()).toEqual({ state: "ready", error: null });
		expect(child.state.killed).toBe(false);
	});

	test("the check before a spawn is over before rqbit starts, and its failure is not fatal", async () => {
		const gate = deferred<void>();
		const sleep = fakeSleep();
		let spawns = 0;
		const supervisor = createSupervisor({
			binPath: "/usr/local/bin/rqbit",
			args: [],
			spawn: () => {
				spawns += 1;
				return fakeChild().handle;
			},
			binExists: async () => true,
			ping: async () => true,
			beforeSpawn: async () => {
				await gate.promise;
				throw new Error("disk");
			},
			onReady: async () => {},
			sleep: sleep.sleep,
			log: fakeLog(),
		});

		supervisor.start();
		await flush();
		expect(spawns).toBe(0);

		gate.resolve();
		await flushUntil(() => supervisor.status().state === "ready");
		expect(spawns).toBe(1);
	});

	test("ping never answers: kills the child and respawns only once it has exited", async () => {
		const sleep = fakeSleep();
		const children = [fakeChild(), fakeChild()];
		let spawns = 0;
		const deps: SupervisorDeps = {
			binPath: "/usr/local/bin/rqbit",
			args: [],
			spawn: () => (children[spawns++] as (typeof children)[number]).handle,
			binExists: async () => true,
			ping: async () => false,
			onReady: async () => {},
			sleep: sleep.sleep,
			log: fakeLog(),
		};
		const supervisor = createSupervisor(deps);

		supervisor.start();
		await flushUntil(
			() => supervisor.status().state === "unavailable",
			200_000,
		);

		expect(children[0]?.state.killed).toBe(true);
		expect(supervisor.status().state).toBe("unavailable");

		// Still shutting down: two rqbits on one session directory corrupt it.
		await flush();
		expect(sleep.backoffCalls()).toEqual([]);
		expect(spawns).toBe(1);

		children[0]?.exit(0);
		await flushUntil(() => sleep.backoffCalls().length > 0);
		expect(sleep.backoffCalls()).toEqual([1000]);
		sleep.resolveNextBackoff();
		await flushUntil(() => spawns === 2);
		expect(spawns).toBe(2);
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
		await flushUntil(() => supervisor.status().state === "ready");
		expect(spawnCount).toBe(1);

		const stopping = supervisor.stop();
		child.exit(0); // simulate the OS finishing the process after kill()
		await stopping;

		expect(child.state.killed).toBe(true);
		expect(spawnCount).toBe(1);
	});

	test("stop() during a pending binExists: no spawn, no onReady, stop still resolves", async () => {
		const sleep = fakeSleep();
		const binExistsGate = deferred<boolean>();
		let spawnCount = 0;
		let onReadyCalls = 0;
		const deps: SupervisorDeps = {
			binPath: "/usr/local/bin/rqbit",
			args: [],
			spawn: () => {
				spawnCount += 1;
				return fakeChild().handle;
			},
			binExists: () => binExistsGate.promise,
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

		const stopping = supervisor.stop();
		binExistsGate.resolve(true);
		await stopping;

		expect(spawnCount).toBe(0);
		expect(onReadyCalls).toBe(0);
	});

	test("stop() during ready polling ends promptly, without a timeout warning or backoff", async () => {
		const sleep = fakeSleep();
		const child = fakeChild();
		let spawnCount = 0;
		const warnMessages: string[] = [];
		const deps: SupervisorDeps = {
			binPath: "/usr/local/bin/rqbit",
			args: [],
			spawn: () => {
				spawnCount += 1;
				return child.handle;
			},
			binExists: async () => true,
			ping: async () => false,
			onReady: async () => {},
			sleep: sleep.sleep,
			log: {
				info: () => {},
				warn: (_o, m) => warnMessages.push(m),
				error: () => {},
			},
		};
		const supervisor = createSupervisor(deps);

		supervisor.start();
		await flushUntil(() => spawnCount >= 1);

		const stopping = supervisor.stop();
		await stopping;

		expect(child.state.killed).toBe(true);
		expect(spawnCount).toBe(1);
		expect(sleep.backoffCalls()).toEqual([]);
		expect(warnMessages.some((m) => m.includes("did not become ready"))).toBe(
			false,
		);
	});

	test("stop() during onReady: no respawn, winds down once exited resolves", async () => {
		const sleep = fakeSleep();
		const child = fakeChild();
		const onReadyGate = deferred<void>();
		let spawnCount = 0;
		let onReadyCalls = 0;
		const deps: SupervisorDeps = {
			binPath: "/usr/local/bin/rqbit",
			args: [],
			spawn: () => {
				spawnCount += 1;
				return child.handle;
			},
			binExists: async () => true,
			ping: async () => true,
			onReady: () => {
				onReadyCalls += 1;
				return onReadyGate.promise;
			},
			sleep: sleep.sleep,
			log: fakeLog(),
		};
		const supervisor = createSupervisor(deps);

		supervisor.start();
		await flushUntil(() => supervisor.status().state === "ready");
		expect(onReadyCalls).toBe(1);

		const stopping = supervisor.stop();
		onReadyGate.resolve();
		child.exit(0);
		await stopping;

		expect(child.state.killed).toBe(true);
		expect(spawnCount).toBe(1);
		expect(onReadyCalls).toBe(1);
	});

	test("child exits before becoming ready: exit code logged, unavailable, backs off", async () => {
		const sleep = fakeSleep();
		const child = fakeChild();
		let spawnCount = 0;
		const warnCalls: Array<{ o: object; m: string }> = [];
		const deps: SupervisorDeps = {
			binPath: "/usr/local/bin/rqbit",
			args: [],
			spawn: () => {
				spawnCount += 1;
				return child.handle;
			},
			binExists: async () => true,
			// Never answers — the only way the ready-poll race can resolve is via handle.exited,
			// so this deterministically exercises the "exit wins the race" path without
			// depending on microtask-ordering between two already-resolved fakes.
			ping: () => new Promise<boolean>(() => {}),
			onReady: async () => {},
			sleep: sleep.sleep,
			log: {
				info: () => {},
				warn: (o, m) => warnCalls.push({ o, m }),
				error: () => {},
			},
		};
		const supervisor = createSupervisor(deps);

		supervisor.start();
		await flushUntil(() => spawnCount >= 1);
		child.exit(7);
		await flushUntil(() => supervisor.status().state === "unavailable");

		expect(supervisor.status()).toEqual({
			state: "unavailable",
			error: "rqbit exited with code 7 before becoming ready",
		});
		expect(sleep.backoffCalls()).toEqual([1000]);
		expect(
			warnCalls.some(
				(c) =>
					c.m === "rqbit exited before becoming ready" &&
					(c.o as { exitCode: number }).exitCode === 7,
			),
		).toBe(true);
	});

	test("binExists throwing is logged, goes unavailable, retried with backoff", async () => {
		const sleep = fakeSleep();
		let binExistsCalls = 0;
		const deps: SupervisorDeps = {
			binPath: "/usr/local/bin/rqbit",
			args: [],
			spawn: () => fakeChild().handle,
			binExists: async () => {
				binExistsCalls += 1;
				throw new Error("fs exploded");
			},
			ping: async () => true,
			onReady: async () => {},
			sleep: sleep.sleep,
			log: fakeLog(),
		};
		const supervisor = createSupervisor(deps);

		supervisor.start();
		await flush();
		expect(supervisor.status().state).toBe("unavailable");
		expect(sleep.backoffCalls()).toEqual([1000]);

		sleep.resolveNextBackoff();
		await flushUntil(() => binExistsCalls >= 2);
		expect(sleep.backoffCalls()).toEqual([1000, 2000]);

		const stopping = supervisor.stop();
		sleep.resolveNextBackoff();
		await stopping;
	});

	test("spawn throwing is logged, goes unavailable, retried with backoff", async () => {
		const sleep = fakeSleep();
		let spawnAttempts = 0;
		const deps: SupervisorDeps = {
			binPath: "/usr/local/bin/rqbit",
			args: [],
			spawn: () => {
				spawnAttempts += 1;
				throw new Error("ENOENT");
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
		expect(supervisor.status().state).toBe("unavailable");
		expect(sleep.backoffCalls()).toEqual([1000]);

		sleep.resolveNextBackoff();
		await flushUntil(() => spawnAttempts >= 2);
		expect(sleep.backoffCalls()).toEqual([1000, 2000]);

		const stopping = supervisor.stop();
		sleep.resolveNextBackoff();
		await stopping;
	});

	test("stop() during backoff resolves without waiting for the sleep", async () => {
		const sleep = fakeSleep();
		let spawnCount = 0;
		const deps: SupervisorDeps = {
			binPath: "/usr/local/bin/rqbit",
			args: [],
			spawn: () => {
				spawnCount += 1;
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
		await flushUntil(() => sleep.calls.length >= 1);
		expect(sleep.backoffCalls()).toEqual([1000]);

		// Deliberately never call resolveNextBackoff(): stop() must not wait for it.
		await supervisor.stop();

		expect(spawnCount).toBe(0);
	});
});
