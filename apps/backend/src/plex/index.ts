/**
 * Plex composition: follows deletions, cleans up what has been watched, and brings the Plex
 * watchlist and next seasons to «Жду». Every part is switched on in Settings → Plex.
 */
import { readdir, stat, unlink } from "node:fs/promises";

import { engine, engineTorrents, setBeforeEngineSpawn } from "../engine";
import { createDiskSync } from "../engine/disk-sync";
import {
	EngineUnavailableError,
	type TorrentFiles,
} from "../engine/engine.types";
import { skipWhileRunning } from "../engine/skip-while-running";
import { plexSettings } from "../settings/provider-config.live";
import {
	extractTopicId,
	fetchTitleSchedule,
	isWithinNightlyWindow,
	listWatchesByState,
	normalizeTopicId,
	seasonAfter,
	titleLibrary,
	waitingSearch,
	watchlist,
} from "../title";
import { env } from "../utils/env";
import { logger } from "../utils/logger";
import { createCleanup } from "./cleanup";
import { createNextSeason } from "./next-season";
import { createPlexConnection } from "./plex-connection";
import {
	filterHandled,
	listPlayback,
	markHandled,
	savePlayback,
} from "./plex.repository";
import { createWatchlistImport } from "./watchlist-import";

const MINUTE_MS = 60_000;
const IMPORT_INTERVAL_MS = 15 * MINUTE_MS;

export const plexConnection = createPlexConnection({ settings: plexSettings });

function isMissing(error: unknown): boolean {
	return (
		error instanceof Error &&
		"code" in error &&
		(error.code === "ENOENT" || error.code === "ENOTDIR")
	);
}

/** `null` only when the path does not exist; any other failure is thrown. */
async function orNull<T>(read: Promise<T>): Promise<T | null> {
	try {
		return await read;
	} catch (error) {
		if (isMissing(error)) return null;
		throw error;
	}
}

async function followedWatches(torrents: TorrentFiles[]) {
	const watches = await listWatchesByState(["tracking", "paused"]);
	return torrents.flatMap((torrent) => {
		const topicId = torrent.topicId && normalizeTopicId(torrent.topicId);
		const watch = watches.find(
			({ qbHash, topicUrl }) =>
				qbHash === torrent.id ||
				(topicId && topicUrl && extractTopicId(topicUrl) === topicId),
		);
		return watch ? [{ hash: torrent.id, watch }] : [];
	});
}

/** With the watch left on, the next version of the Topic would download everything again. */
async function removeTorrent(torrent: TorrentFiles): Promise<void> {
	const followed = await followedWatches([torrent]);
	await engine.remove([torrent.id]);
	for (const { watch } of followed) {
		await watchlist.remove({ id: watch.id });
	}
}

const diskSync = createDiskSync({
	root: env.DOWNLOADS_DIR,
	isEnabled: async () => (await plexSettings.load()).followDeletions,
	listTorrentFiles: () => engine.listTorrentFiles(),
	listFileStates: () => engineTorrents.listFileStates(),
	saveSeenFiles: (hash, seenFiles) =>
		engineTorrents.saveFileState(hash, { seenFiles }),
	removeTorrent,
	excludeGoneFiles: (hash, paths) => engine.excludeGoneFiles(hash, paths),
	reopen: (hash) => engine.reopen(hash),
	isQuietHour: () => isWithinNightlyWindow(new Date()),
	fs: {
		allocatedBytes: async (file) => {
			const stats = await orNull(stat(file));
			return stats && stats.blocks * 512;
		},
		isEmptyDir: async (dir) => {
			const entries = await orNull(readdir(dir));
			return entries && entries.length === 0;
		},
		unlink,
	},
	log: {
		info: (o, m) => logger.info(o, m),
		warn: (o, m) => logger.warn(o, m),
	},
});

export const cleanup = createCleanup({
	root: env.DOWNLOADS_DIR,
	loadOptions: async () => (await plexSettings.load()).cleanup,
	getServer: () => plexConnection.getServer(),
	listTorrentFiles: () => engine.listTorrentFiles(),
	listTrackedHashes: async (torrents) =>
		new Set((await followedWatches(torrents)).map(({ hash }) => hash)),
	listPlayback,
	getFreeBytes: () => engine.getFreeSpace(),
	removeTorrent,
	now: () => Date.now(),
});

const watchlistImport = createWatchlistImport({
	listWatchlist: () => plexConnection.listWatchlist(),
	resolveTitleId: (entry) => plexConnection.resolveTitleId(entry),
	filterHandled,
	markHandled,
	listOwnedTitles: async () => {
		const [{ titles }, inPlex] = await Promise.all([
			titleLibrary.list(),
			plexConnection.getServer().then((server) => server.listTitles()),
		]);
		return new Set([
			...Object.keys(titles),
			...inPlex.map(({ titleId }) => titleId),
		]);
	},
	wait: async (titleId) => {
		const { id } = await watchlist.wait({ titleId });
		await waitingSearch.checkOne(id);
	},
	onError: ({ guid }, err) =>
		logger.warn({ err, guid }, "plex: watchlist entry skipped for now"),
});

const nextSeason = createNextSeason({
	listViews: async () => (await plexConnection.getServer()).listViews(),
	listItems: async () => (await plexConnection.getServer()).listItems(),
	listTitles: async () => (await plexConnection.getServer()).listTitles(),
	fetchSchedule: fetchTitleSchedule,
	seasonAfter,
	filterHandled,
	markHandled,
	waitSeason: async (titleId, season) => {
		const { titles } = await titleLibrary.list();
		if (titles[titleId]?.seasons[season]) return false;
		const record = await watchlist.waitSeason({ titleId, season });
		if (record) await waitingSearch.checkOne(record.id);
		return record !== null;
	},
	onError: (titleId, err) =>
		logger.warn({ err, titleId }, "plex: next season skipped for now"),
});

/** Notes who is watching what, so that an unfinished film is not cleaned up. */
async function notePlayback(): Promise<void> {
	const { cleanup: options, token } = await plexSettings.load();
	if (options.mode === "off" || token === null) return;
	const server = await plexConnection.getServer();
	await savePlayback(await server.listPlaying(), new Date());
}

async function importWatchlist(): Promise<void> {
	const config = await plexSettings.load();
	if (config.token === null || !config.importWatchlist) return;
	if (config.isWatchlistSeeded) {
		const { added } = await watchlistImport.run();
		if (added > 0) logger.info({ added }, "plex: watchlist imported");
	} else {
		await watchlistImport.seed();
		await plexSettings.patch((current) => ({
			isWatchlistSeeded: current.importWatchlist,
		}));
	}
}

async function waitNextSeasons(): Promise<void> {
	const config = await plexSettings.load();
	if (config.token === null || !config.nextSeason || !config.nextSeasonSince) {
		return;
	}
	const { added } = await nextSeason.run(Date.parse(config.nextSeasonSince));
	if (added > 0) logger.info({ added }, "plex: next seasons are waited for");
}

/** Repeats a job; a failure (Plex or the engine being away) is logged and tried again. */
function repeat(name: string, intervalMs: number, job: () => Promise<void>) {
	const run = skipWhileRunning(async () => {
		try {
			await job();
		} catch (err) {
			if (err instanceof EngineUnavailableError) return;
			logger.warn({ err, job: name }, "plex: background job failed");
		}
	});
	setInterval(() => void run(), intervalMs);
	return run;
}

let importsNow: Array<() => Promise<boolean>> = [];

/** Call before `startEngine`: deletions made while brotracker was down show only until then. */
export function startPlex(): void {
	setBeforeEngineSpawn(() => diskSync.beforeEngineStart());
	repeat("disk-sync", MINUTE_MS, () => diskSync.tick());
	repeat("playback", MINUTE_MS, notePlayback);
	// Apart from each other: plex.tv refusing the watchlist must not hold the seasons back.
	importsNow = [
		repeat("watchlist", IMPORT_INTERVAL_MS, importWatchlist),
		repeat("next-season", IMPORT_INTERVAL_MS, waitNextSeasons),
	];
}

/** After the settings changed: the watchlist as it is now is the starting point. */
export function applyPlexSettings(): void {
	for (const run of importsNow) void run();
}
