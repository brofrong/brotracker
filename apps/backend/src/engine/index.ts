import { readdir, rmdir, stat, statfs, unlink, utimes } from "node:fs/promises";
import path from "node:path";

import { db } from "../db/db";
import { deriveStreamKey } from "../http/stream-signing";
import { ensureBetterAuthSecret } from "../settings/app-settings";
import { providerConfig } from "../settings/provider-config.live";
import { setOnDownloadsLimitsChanged } from "../settings/provider-settings";
import { fetchTorrentFile } from "../torrent/torrent-file.live";
import { env } from "../utils/env";
import { logger } from "../utils/logger";
import { createAddFromTracker } from "./add-from-tracker";
import { createEngine } from "./engine";
import { createEngineTorrentRepository } from "./engine-torrent.repository";
import { EngineUnavailableError } from "./engine.types";
import { createFileDates } from "./file-dates";
import { createRqbitClient } from "./rqbit.client";
import { skipWhileRunning } from "./skip-while-running";
import {
	type ChildHandle,
	createSupervisor,
	type EngineStatus,
	rqbitArgs,
} from "./supervisor";

/** Merges lines pushed from multiple producers (stdout + stderr) into one ordered stream. */
function createLineQueue(): {
	push: (line: string) => void;
	close: () => void;
	iterable: AsyncIterable<string>;
} {
	const queue: string[] = [];
	let wake: (() => void) | null = null;
	let closed = false;

	async function* generator(): AsyncGenerator<string> {
		while (true) {
			while (queue.length > 0) {
				yield queue.shift() as string;
			}
			if (closed) {
				return;
			}
			await new Promise<void>((resolve) => {
				wake = resolve;
			});
		}
	}

	return {
		push(line) {
			queue.push(line);
			wake?.();
			wake = null;
		},
		close() {
			closed = true;
			wake?.();
			wake = null;
		},
		iterable: generator(),
	};
}

async function pumpLines(
	stream: ReadableStream<Uint8Array> | null,
	onLine: (line: string) => void,
): Promise<void> {
	if (!stream) {
		return;
	}
	const reader = stream.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) {
				break;
			}
			buffer += decoder.decode(value, { stream: true });
			let newlineIndex = buffer.indexOf("\n");
			while (newlineIndex !== -1) {
				onLine(buffer.slice(0, newlineIndex).replace(/\r$/, ""));
				buffer = buffer.slice(newlineIndex + 1);
				newlineIndex = buffer.indexOf("\n");
			}
		}
		if (buffer.length > 0) {
			onLine(buffer);
		}
	} finally {
		reader.releaseLock();
	}
}

/** Real `Bun.spawn` wiring, adapted to the supervisor's `ChildHandle` shape. */
function spawnRqbit(bin: string, args: string[]): ChildHandle {
	const proc = Bun.spawn([bin, ...args], {
		stdout: "pipe",
		stderr: "pipe",
	});

	const queue = createLineQueue();
	let pumpsRemaining = 2;
	function onPumpDone() {
		pumpsRemaining -= 1;
		if (pumpsRemaining === 0) {
			queue.close();
		}
	}
	void pumpLines(proc.stdout, queue.push).finally(onPumpDone);
	void pumpLines(proc.stderr, queue.push).finally(onPumpDone);

	return {
		exited: proc.exited,
		kill: () => proc.kill(),
		lines: queue.iterable,
	};
}

/** rqbit's HTTP client has no built-in timeout; a hung ping must not block the ready-wait forever. */
async function pingRqbit(): Promise<boolean> {
	try {
		const response = await fetch(`http://127.0.0.1:${env.RQBIT_API_PORT}/`, {
			signal: AbortSignal.timeout(1000),
		});
		return response.ok;
	} catch {
		return false;
	}
}

let beforeEngineSpawn: () => Promise<void> = async () => {};

/** What has to look at the downloads before rqbit touches them. Set before `startEngine`. */
export function setBeforeEngineSpawn(handler: () => Promise<void>): void {
	beforeEngineSpawn = handler;
}

const client = createRqbitClient({
	baseUrl: `http://127.0.0.1:${env.RQBIT_API_PORT}`,
});

const fileDates = createFileDates({
	client,
	listFiles: async function* () {
		const entries = await readdir(env.DOWNLOADS_DIR, {
			recursive: true,
			withFileTypes: true,
		});
		for (const entry of entries) {
			if (entry.isFile()) yield path.join(entry.parentPath, entry.name);
		}
	},
	stat: async (file) => {
		const found = await stat(file).catch(() => null);
		return found && { size: found.size, modifiedMs: found.mtimeMs };
	},
	setModified: async (file, seconds) => {
		await utimes(file, (await stat(file)).atimeMs / 1000, seconds);
	},
	log: {
		info: (o, m) => logger.info(o, m),
		warn: (o, m) => logger.warn(o, m),
	},
});

const supervisor = createSupervisor({
	binPath: env.RQBIT_BIN,
	args: rqbitArgs({
		apiPort: env.RQBIT_API_PORT,
		listenPort: env.RQBIT_LISTEN_PORT,
		stateDir: env.RQBIT_STATE_DIR,
		downloadsDir: env.DOWNLOADS_DIR,
	}),
	spawn: spawnRqbit,
	binExists: (bin) => Bun.file(bin).exists(),
	ping: pingRqbit,
	beforeSpawn: async () => {
		await fileDates.save();
		await beforeEngineSpawn();
	},
	onReady: () => engine.applySavedLimits(),
	sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
	log: {
		info: (o, m) => logger.info(o, m),
		warn: (o, m) => logger.warn(o, m),
		error: (o, m) => logger.error(o, m),
	},
});

export const engineTorrents = createEngineTorrentRepository(db);

export const engine = createEngine({
	client,
	repo: engineTorrents,
	supervisorStatus: () => supervisor.status(),
	loadDownloads: providerConfig.loadDownloads,
	saveDownloads: async (config) => {
		await providerConfig.saveDownloads(config);
	},
	downloadsDir: env.DOWNLOADS_DIR,
	statfs,
	fs: { unlink, rmdir },
	now: () => Date.now(),
});

export const addFromTracker = createAddFromTracker({
	fetchTorrentFile,
	addTorrent: (input) => engine.addTorrent(input),
});

/**
 * Re-applies the saved download/upload limits to rqbit after `settings.downloads.set`
 * persists them. `applySavedLimits` reloads the config itself, so the new limits passed
 * here aren't needed. The engine being down is expected (limits are re-applied by the
 * supervisor's `onReady` hook whenever rqbit comes up), so that error is swallowed.
 */
setOnDownloadsLimitsChanged(async () => {
	try {
		await engine.applySavedLimits();
	} catch (error) {
		if (!(error instanceof EngineUnavailableError)) {
			throw error;
		}
	}
});

let streamKey: Promise<Uint8Array> | null = null;

/** The stream-link signing key, derived once from the Better Auth secret (retried after a failure). */
export function getStreamKey(): Promise<Uint8Array> {
	streamKey ??= ensureBetterAuthSecret()
		.then(deriveStreamKey)
		.catch((error: unknown) => {
			streamKey = null;
			throw error;
		});
	return streamKey;
}

export function onEngineStatus(cb: (status: EngineStatus) => void): () => void {
	return supervisor.onStatusChange(cb);
}

/** Plex and Jellyfin wait a little before they look at a changed file, so this has to be quick. */
const RESTORE_DATES_INTERVAL_MS = 1000;

const restoreFileDates = skipWhileRunning(async () => {
	if (supervisor.status().state !== "ready") return;
	try {
		await fileDates.restore();
	} catch (err) {
		logger.warn({ err }, "file dates: rqbit did not answer");
	}
});

let started = false;
let restoreTimer: ReturnType<typeof setInterval> | undefined;

/** Starts the rqbit supervisor. Idempotent. Call once, after migrations run. */
export function startEngine(): void {
	if (started) {
		return;
	}
	started = true;
	supervisor.start();
	restoreTimer = setInterval(
		() => void restoreFileDates(),
		RESTORE_DATES_INTERVAL_MS,
	);
}

/** Stops the rqbit supervisor, killing the child process if one is running. */
export async function stopEngine(): Promise<void> {
	started = false;
	clearInterval(restoreTimer);
	await supervisor.stop();
}
