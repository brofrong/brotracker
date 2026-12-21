/** How often we poll rqbit's HTTP API while waiting for it to come up. */
const READY_POLL_MS = 250;

/** How long we wait for rqbit to answer a ping before giving up on this spawn attempt. */
const READY_TIMEOUT_MS = 15_000;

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
		"server",
		"start",
		"--persistence-location",
		`${o.stateDir}/session`,
		o.downloadsDir,
	];
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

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

	/** Polls `ping` every READY_POLL_MS up to READY_TIMEOUT_MS. */
	async function waitUntilReady(): Promise<boolean> {
		const maxTries = Math.ceil(READY_TIMEOUT_MS / READY_POLL_MS);
		for (let i = 0; i < maxTries; i++) {
			if (await deps.ping()) {
				return true;
			}
			await deps.sleep(READY_POLL_MS);
		}
		return false;
	}

	async function backoffAndWait(): Promise<void> {
		await deps.sleep(backoffMs(attempt));
		attempt += 1;
	}

	async function runLoop(): Promise<void> {
		while (!stopped) {
			const exists = await deps.binExists(deps.binPath);
			if (!exists) {
				const error = `rqbit binary not found: ${deps.binPath}`;
				deps.log.warn({ engine: "rqbit", binPath: deps.binPath }, error);
				setStatus({ state: "unavailable", error });
				await backoffAndWait();
				continue;
			}

			setStatus({ state: "starting", error: null });
			const handle = deps.spawn(deps.binPath, deps.args);
			child = handle;
			void pipeLines(handle);

			const ready = await waitUntilReady();
			if (!ready) {
				handle.kill();
				child = null;
				const error = `rqbit did not become ready within ${READY_TIMEOUT_MS}ms`;
				deps.log.warn({ engine: "rqbit" }, error);
				setStatus({ state: "unavailable", error });
				await backoffAndWait();
				continue;
			}

			attempt = 0;
			setStatus({ state: "ready", error: null });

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
			loopPromise = runLoop().catch((error) => {
				deps.log.error(
					{ engine: "rqbit", error: errorMessage(error) },
					"supervisor loop crashed",
				);
			});
		},

		async stop() {
			stopped = true;
			if (child) {
				child.kill();
			}
			if (loopPromise) {
				await loopPromise;
			}
			loopPromise = null;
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
