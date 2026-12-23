import { topicUrlFromId } from "../topic-tag";
import { NO_WATCH_DETAILS, type TitleWatchRecord } from "./check-topic-now";

export type EngineTorrentSummary = {
	hash: string;
	name: string;
	savePath: string;
	topicId: string | null;
	size: number;
};

export type SyncWatchesFromEngineDeps = {
	listTorrents: () => Promise<EngineTorrentSummary[]>;
	getSeriesPath: () => Promise<string | null>;
	loadWatch: (topicUrl: string) => Promise<TitleWatchRecord | null>;
	saveWatch: (record: TitleWatchRecord) => Promise<void>;
	isCompletePack: (torrentName: string) => boolean;
	now: () => string;
	/** A Topic some watch moved on from (the previous season) is not watched anew. */
	isIgnoredTopic?: (topicUrl: string) => Promise<boolean>;
};

function isUnderSeriesPath(savePath: string, seriesPath: string): boolean {
	const normalizedSave = savePath.replace(/\/+$/u, "");
	const normalizedSeries = seriesPath.replace(/\/+$/u, "");
	return (
		normalizedSave === normalizedSeries ||
		normalizedSave.startsWith(`${normalizedSeries}/`)
	);
}

/**
 * Starts watching series found in the engine and keeps the live hash fresh.
 * It never completes a watch: whether a series is over is TMDB's call
 * (see `completion.ts`), not something a pack's name can tell.
 */
export async function syncWatchesFromEngine(
	deps: SyncWatchesFromEngineDeps,
): Promise<{ upserted: number }> {
	const seriesPath = await deps.getSeriesPath();
	if (!seriesPath) {
		return { upserted: 0 };
	}

	const torrents = await deps.listTorrents();
	let upserted = 0;

	for (const torrent of torrents) {
		if (!isUnderSeriesPath(torrent.savePath, seriesPath)) {
			continue;
		}

		const topicId = torrent.topicId;
		if (!topicId) {
			continue;
		}

		const topicUrl = topicUrlFromId(topicId);
		const existing = await deps.loadWatch(topicUrl);

		if (!existing) {
			if (
				deps.isCompletePack(torrent.name) ||
				(await deps.isIgnoredTopic?.(topicUrl))
			) {
				continue;
			}
			await deps.saveWatch({
				id: crypto.randomUUID(),
				topicUrl,
				titleId: null,
				kind: "tv",
				watch: "tracking",
				source: "auto-qb",
				season: null,
				titleName: null,
				poster: null,
				year: null,
				size: torrent.size,
				registeredAt: null,
				contentHash: null,
				qbHash: torrent.hash,
				lastCheckedAt: null,
				lastChangedAt: null,
				lastError: null,
				waitingOutcome: null,
				waitingOutcomeDetail: null,
				...NO_WATCH_DETAILS,
				createdAt: deps.now(),
			});
			upserted += 1;
			continue;
		}

		await deps.saveWatch({
			...existing,
			qbHash: torrent.hash,
			size: existing.size ?? torrent.size,
		});
		if (existing.watch === "tracking") {
			upserted += 1;
		}
	}

	return { upserted };
}
