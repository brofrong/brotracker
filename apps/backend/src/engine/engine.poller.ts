import EventEmitter, { on } from "node:events";

import { logger } from "../utils/logger";
import { EngineUnavailableError, type LiveTorrent } from "./engine.types";
import { engine } from "./index";
import { skipWhileRunning } from "./skip-while-running";

const POLL_INTERVAL_MS = 2000;

export const torrentUpdateEvents = new EventEmitter();

let subscriberCount = 0;
let pollInterval: ReturnType<typeof setInterval> | null = null;

async function pollTorrents() {
	try {
		const torrents = await engine.listTorrents();
		torrentUpdateEvents.emit("update", torrents);
	} catch (error) {
		// The engine being down is expected while rqbit (re)spawns; any other failure is
		// unexpected but must not crash the polling loop or the live subscription either.
		if (!(error instanceof EngineUnavailableError)) {
			logger.warn(
				{ err: error instanceof Error ? error.message : String(error) },
				"engine poll failed",
			);
		}
		torrentUpdateEvents.emit("update", []);
	}
}

/** Interval ticks skip while the previous poll is still running, so a slow rqbit can't pile them up. */
const pollTick = skipWhileRunning(pollTorrents);

/** Push a fresh torrent snapshot to live subscribers immediately. */
export async function refreshTorrentUpdates(): Promise<void> {
	await pollTorrents();
}

function startPolling() {
	void pollTick();
	pollInterval = setInterval(() => {
		void pollTick();
	}, POLL_INTERVAL_MS);
}

function stopPolling() {
	if (pollInterval) {
		clearInterval(pollInterval);
		pollInterval = null;
	}
}

export function subscribeToTorrentUpdates(): () => void {
	subscriberCount += 1;
	if (subscriberCount === 1) {
		startPolling();
	}

	return () => {
		subscriberCount -= 1;
		if (subscriberCount === 0) {
			stopPolling();
		}
	};
}

export async function* iterateTorrentUpdates(
	signal: AbortSignal | undefined,
): AsyncGenerator<LiveTorrent[]> {
	const unsubscribe = subscribeToTorrentUpdates();

	try {
		const iterable = on(torrentUpdateEvents, "update", { signal });
		for await (const [torrents] of iterable) {
			yield torrents as LiveTorrent[];
		}
	} finally {
		unsubscribe();
	}
}
