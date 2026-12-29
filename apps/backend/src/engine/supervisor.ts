/** How often we poll rqbit's HTTP API while waiting for it to come up. */
const READY_POLL_MS = 250;

/**
 * How long we wait for rqbit to answer a ping before giving up on this spawn attempt. rqbit opens
 * its API only after it has restored every torrent, which takes minutes for a large library on a
 * slow disk, and killing it halfway only starts that over. A crash is noticed right away through
 * `exited`, so this only bounds a process that is alive but stuck.
 */
const READY_TIMEOUT_MS = 30 * 60_000;

export type EngineStatus = {
	state: "starting" | "ready" | "unavailable";
	error: string | null;
};

/** A spawned rqbit process, as the supervisor needs to see it. Real wiring lives in engine/index.ts. */
export type ChildHandle = {
	exited: Promise<number>;
	kill(): void;
	lines: AsyncIterable<string>;
};

export type SupervisorDeps = {
	binPath: string;
	args: string[];
	spawn: (bin: string, args: string[]) => ChildHandle;
	binExists: (bin: string) => Promise<boolean>;
	ping: () => Promise<boolean>;
	/** Runs before every spawn, while nothing touches the downloads yet. Errors are logged, not fatal. */
	beforeSpawn?: () => Promise<void>;
	/** Re-applies session-scoped settings (e.g. limits) once rqbit is back up. Errors are logged, not fatal. */
	onReady: () => Promise<void>;
	sleep: (ms: number) => Promise<void>;
	log: {
		info: (o: object, m: string) => void;
		warn: (o: object, m: string) => void;
		error: (o: object, m: string) => void;
	};
};

/** 1s, doubling every attempt, capped at 60s. */
export function backoffMs(attempt: number): number {
	return Math.min(1000 * 2 ** attempt, 60_000);
}

/**
 * CLI args for rqbit 9.1.0: global flags (API/listen address, UPnP) come before the
 * `server start` subcommand and its persistence/output-folder positional args.
 */
export function rqbitArgs(o: {
	apiPort: number;
	listenPort: number;
	stateDir: string;
	downloadsDir: string;
}): string[] {
	return [
		"--http-api-listen-addr",
		`127.0.0.1:${o.apiPort}`,
		"--listen-port",
		`${o.listenPort}`,
		"--disable-upnp-port-forward",
		// Media sits on a spinning disk others read too. Even with fastresume rqbit reads a piece of
		// every file: three torrents at a time do that twice as fast as one, five are no faster.
		"--concurrent-init-limit",
		"3",
		"server",
		"start",
		// Without it every restart (each deploy) re-checksums the whole library from disk.
		"--fastresume",
		"--persistence-location",
		`${o.stateDir}/session`,
		o.downloadsDir,
	];
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

type ReadyOutcome =
	| { kind: "ready" }
	| { kind: "timeout" }
	| { kind: "exited"; exitCode: number }
	| { kind: "stopped" };

/**
 * Supervises one rqbit child process: spawns it, waits for it to answer pings, calls `onReady`,
 * and respawns with exponential backoff whenever the binary is missing, it never becomes ready,
 * or it exits — forever, until `stop()` is called. Pure orchestration over injected deps; the
 * real `Bun.spawn`/`binExists` wiring lives in engine/index.ts.
 */
export function createSupervisor(deps: SupervisorDeps): {
	start(): void;
	stop(): Promise<void>;
	status(): EngineStatus;
	onStatusChange(cb: (s: EngineStatus) => void): () => void;
} {
	let status: EngineStatus = { state: "starting", error: null };
	let stopped = true;
	let attempt = 0;
	let child: ChildHandle | null = null;
	let loopPromise: Promise<void> | null = null;
	// Resolved the instant stop() is called, so an in-flight sleep (backoff or ready-poll) wakes
	// up immediately instead of waiting out its full delay.
	let stopSignal: Promise<void> | null = null;
	let resolveStopSignal: (() => void) | null = null;
	const listeners = new Set<(s: EngineStatus) => void>();

	function setStatus(next: EngineStatus): void {
		status = next;
		for (const listener of listeners) {
			listener(next);
		}
	}

	async function pipeLines(handle: ChildHandle): Promise<void> {
		try {
			for await (const line of handle.lines) {
				deps.log.info({ engine: "rqbit" }, line);
			}
		} catch {
			// The process's output stream ending abruptly isn't a supervision failure on its own;
			// exit-code handling below is what decides that.
		}
	}

	async function interruptibleSleep(ms: number): Promise<void> {
		if (!stopSignal) {
			await deps.sleep(ms);
			return;
		}
		await Promise.race([deps.sleep(ms), stopSignal]);
	}

	async function backoffAndWait(): Promise<void> {
		await interruptibleSleep(backoffMs(attempt));
		attempt += 1;
	}

	/**
	 * Polls `ping` every READY_POLL_MS up to READY_TIMEOUT_MS, racing each poll against the
	 * child dying first (so a pre-ready crash is caught instead of polling out the full timeout)
	 * and checking `stopped` so a stop() during the poll doesn't wait it out either.
	 */
	async function waitUntilReady(handle: ChildHandle): Promise<ReadyOutcome> {
		const maxTries = Math.ceil(READY_TIMEOUT_MS / READY_POLL_MS);
		for (let i = 0; i < maxTries; i++) {
			if (stopped) {
				return { kind: "stopped" };
			}

			const result = await Promise.race([
				deps.ping().then((ok) => ({ kind: "ping" as const, ok })),
				handle.exited.then((exitCode) => ({
					kind: "exited" as const,
					exitCode,
				})),
			]);

			if (result.kind === "exited") {
				return { kind: "exited", exitCode: result.exitCode };
			}
			if (result.ok) {
				return { kind: "ready" };
			}
			if (stopped) {
				return { kind: "stopped" };
			}

			await interruptibleSleep(READY_POLL_MS);
		}
		return stopped ? { kind: "stopped" } : { kind: "timeout" };
	}

	async function runLoop(): Promise<void> {
		while (!stopped) {
			let exists: boolean;
			try {
				exists = await deps.binExists(deps.binPath);
			} catch (error) {
				const message = `rqbit binExists check failed: ${errorMessage(error)}`;
				deps.log.warn({ engine: "rqbit" }, message);
				setStatus({ state: "unavailable", error: message });
				await backoffAndWait();
				continue;
			}

			if (stopped) {
				break;
			}

			if (!exists) {
				const message = `rqbit binary not found: ${deps.binPath}`;
				deps.log.warn({ engine: "rqbit", binPath: deps.binPath }, message);
				setStatus({ state: "unavailable", error: message });
				await backoffAndWait();
				continue;
			}

			setStatus({ state: "starting", error: null });

			try {
				await deps.beforeSpawn?.();
			} catch (error) {
				deps.log.error(
					{ engine: "rqbit", error: errorMessage(error) },
					"beforeSpawn failed",
				);
			}
			if (stopped) {
				break;
			}

			let handle: ChildHandle;
			try {
				handle = deps.spawn(deps.binPath, deps.args);
			} catch (error) {
				const message = `rqbit spawn failed: ${errorMessage(error)}`;
				deps.log.warn({ engine: "rqbit" }, message);
				setStatus({ state: "unavailable", error: message });
				await backoffAndWait();
				continue;
			}

			if (stopped) {
				handle.kill();
				break;
			}

			child = handle;
			void pipeLines(handle);

			const outcome = await waitUntilReady(handle);

			if (outcome.kind === "stopped") {
				handle.kill();
				child = null;
				break;
			}

			if (outcome.kind === "exited") {
				child = null;
				deps.log.warn(
					{ engine: "rqbit", exitCode: outcome.exitCode },
					"rqbit exited before becoming ready",
				);
				setStatus({
					state: "unavailable",
					error: `rqbit exited with code ${outcome.exitCode} before becoming ready`,
				});
				await backoffAndWait();
				continue;
			}

			if (outcome.kind === "timeout") {
				handle.kill();
				const message = `rqbit did not become ready within ${READY_TIMEOUT_MS}ms`;
				deps.log.warn({ engine: "rqbit" }, message);
				setStatus({ state: "unavailable", error: message });
				// rqbit takes seconds to shut down. A second one started meanwhile would write to
				// the same session directory and could lose torrents from it.
				await handle.exited;
				child = null;
				await backoffAndWait();
				continue;
			}

			// outcome.kind === "ready" — but stop() may have landed in the gap between the
			// winning ping resolving and us getting here, so onReady must still not run.
			if (stopped) {
				handle.kill();
				child = null;
				break;
			}

			attempt = 0;
			setStatus({ state: "ready", error: null });
			deps.log.info({ engine: "rqbit" }, "rqbit ready");

			try {
				await deps.onReady();
			} catch (error) {
				deps.log.error(
					{ engine: "rqbit", error: errorMessage(error) },
					"onReady failed",
				);
			}

			const exitCode = await handle.exited;
			child = null;

			if (stopped) {
				break;
			}

			deps.log.warn({ engine: "rqbit", exitCode }, "rqbit exited");
			setStatus({
				state: "unavailable",
				error: `rqbit exited with code ${exitCode}`,
			});
			await backoffAndWait();
		}
	}

	return {
		start() {
			if (loopPromise) {
				return;
			}
			stopped = false;
			attempt = 0;
			let resolve!: () => void;
			stopSignal = new Promise<void>((r) => {
				resolve = r;
			});
			resolveStopSignal = resolve;
			loopPromise = runLoop().catch((error) => {
				deps.log.error(
					{ engine: "rqbit", error: errorMessage(error) },
					"supervisor loop crashed",
				);
			});
		},

		async stop() {
			stopped = true;
			resolveStopSignal?.();
			if (child) {
				child.kill();
			}
			if (loopPromise) {
				await loopPromise;
			}
			loopPromise = null;
			stopSignal = null;
			resolveStopSignal = null;
		},

		status() {
			return status;
		},

		onStatusChange(cb) {
			listeners.add(cb);
			return () => {
				listeners.delete(cb);
			};
		},
	};
}
