import { parseReleaseTitle } from "@brotracker/rutracker-ts/tracker/release-title";
import { desc, eq } from "drizzle-orm";

import type {
	CatalogSearchResult,
	LiveSearchControl,
	LiveSearchSnapshot,
} from "../catalog";
import { catalog } from "../catalog";
import { db } from "../db/db";
import { torrents } from "../db/torrent/torrent.schema";
import { workerRuns } from "../db/workers/worker-run.schema";
import { addFromTracker, engine } from "../engine/index";
import { resolveTmdbCredentials } from "../settings/provider-settings";
import { loadWatchlistSettings } from "../settings/watchlist-settings";
import { createTmdbBrowse } from "../tmdb/browse";
import { fetchTmdbJson } from "../tmdb/fetch-json";
import { logger } from "../utils/logger";
import { createBestRelease } from "./best-release";
import { createListTopicTorrents } from "./engine-torrents";
import { createFetchTmdbMeta } from "./fetch-tmdb-meta";
import { createTitleLibrary } from "./library";
import { listHeldTorrents, loadRelease } from "./library.repository";
import { createDefaultRatingsPort } from "./ratings-port";
import { createRelatedTitles } from "./related";
import { brokenRules, effectiveRules } from "./release-rules";
import {
	createTitleModule,
	TitleAddError,
	TitleLinkError,
	TitleWatchError,
} from "./title";
import { loadAllLinks, upsertLink } from "./title-link.repository";
import { createTitleStatuses } from "./title-status";
import type { TitleTorrentCandidate, TitleTorrentsSearch } from "./title.types";
import { extractTopicId } from "./topic-tag";
import { createWaitingSearch } from "./waiting-search";
import { buildWaitingTarget } from "./waiting-target";
import {
	completion,
	deleteWatch,
	fetchTitleSchedule,
	getTitleWatchFeed,
	listEngineTorrents,
	listRecentWatchEvents,
	listTitledWatches,
	listWatchedTitles,
	listWatchesByState,
	listWatchHistory,
	listWatchlistRecords,
	loadWatchById,
	nightlyWorker,
	watch,
} from "./watch";
import type { TitleWatchRecord } from "./watch/check-topic-now";
import { createWatchlist, WatchlistError } from "./watchlist";

function toCandidate(hit: CatalogSearchResult): TitleTorrentCandidate {
	return {
		torrentId: hit.torrentId,
		title: hit.title,
		size: hit.size,
		seeds: hit.seeds,
		leeches: hit.leeches,
		torrentFileUrl: hit.torrentFileUrl,
		topicUrl: hit.topicUrl,
		hdr: hit.hdr,
		resolution: hit.resolution,
		forumId: hit.forumId,
	};
}

async function searchTorrentsForTitle(
	query: string,
): Promise<TitleTorrentsSearch> {
	const localPromise = catalog
		.search(query)
		.then((page) => page.results.map(toCandidate));

	try {
		const [local, trackerPage] = await Promise.all([
			localPromise,
			catalog.searchRefresh(query, {}),
		]);
		return {
			status: "ok",
			local,
			tracker: trackerPage.results.map(toCandidate),
		};
	} catch (err) {
		const local = await localPromise;
		const trackerError =
			err instanceof Error && err.message === "Tracker unavailable"
				? "unavailable"
				: "error";
		logger.warn(
			{
				err: err instanceof Error ? err.message : String(err),
				query,
				trackerError,
			},
			"title.torrents: tracker search degraded",
		);
		return { status: "degraded", local, trackerError };
	}
}

async function* searchTorrentsLive(
	query: string,
	control: LiveSearchControl,
): AsyncGenerator<LiveSearchSnapshot<TitleTorrentCandidate>> {
	for await (const { sources, results } of catalog.searchLive(
		query,
		{},
		control,
	)) {
		yield { sources, results: results.map(toCandidate) };
	}
}

const listTopicTorrents = createListTopicTorrents(engine);

/** The cached tracker row of a topic, judged by a waiting watch's rules. */
async function judgeRelease(
	record: TitleWatchRecord,
	topicUrl: string,
): Promise<{ title: string; fits: boolean } | null> {
	const topicId = extractTopicId(topicUrl);
	if (!topicId) return null;
	const [rows, settings] = await Promise.all([
		db.select().from(torrents).where(eq(torrents.torrentId, topicId)).limit(1),
		loadWatchlistSettings(),
	]);
	const row = rows[0];
	if (!row) return null;
	const reasons = brokenRules(
		{ candidate: row, parsed: parseReleaseTitle(row.title) },
		effectiveRules(settings, record.wanted, record.ignoredTopics),
	);
	return { title: row.title, fits: reasons.length === 0 };
}

/** Same id as `WATCHLIST_SEARCH_ID` in `workers/`, which imports this module. */
const WATCHLIST_SEARCH_WORKER_ID = "watchlist-search";

async function loadLastSearchStart(): Promise<string | null> {
	const rows = await db
		.select({ startedAt: workerRuns.startedAt })
		.from(workerRuns)
		.where(eq(workerRuns.workerId, WATCHLIST_SEARCH_WORKER_ID))
		.orderBy(desc(workerRuns.startedAt))
		.limit(1);
	return rows[0]?.startedAt.toISOString() ?? null;
}

const ratingsPort = createDefaultRatingsPort();

export const titleModule = createTitleModule({
	fetchTmdbMeta: createFetchTmdbMeta(resolveTmdbCredentials),
	loadRelease,
	getRatings: ratingsPort.getRatings,
	searchTorrents: searchTorrentsForTitle,
	searchTorrentsLive,
	listTopicTorrents,
	addFromTracker,
	loadWatchByTopicUrl: watch.loadByTopicUrl,
	loadWatchByTitleId: watch.loadByTitleId,
	saveWatch: watch.save,
	deleteWatch,
	judgeRelease,
	recordEvent: watch.recordEvent,
	listEngineTorrents,
	now: watch.now,
	enqueueWatchTask: watch.enqueueTask,
	processWatchTask: watch.processTask,
	upsertLink,
	loadAllLinks,
	listTitledWatches,
});

/** Tracker-only search for «Жду»; throws when the trackers are unavailable. */
async function searchTracker(query: string): Promise<TitleTorrentCandidate[]> {
	const page = await catalog.searchRefresh(query, {});
	return page.results.map(toCandidate);
}

/** Watch search metadata always comes from TMDB `ru-RU` (Russian name for queries). */
const getTitleRu = (titleId: string) =>
	titleModule.get({ id: titleId, language: "ru-RU" });

export const bestRelease = createBestRelease({
	getTitle: getTitleRu,
	searchTracker,
	loadRules: loadWatchlistSettings,
	loadWanted: async (titleId) =>
		(await watch.loadByTitleId(titleId))?.wanted ?? null,
	listTopicTorrents,
});

const search = createWaitingSearch({
	listWaiting: () => listWatchesByState(["waiting"]),
	listDownloading: () => listWatchesByState(["downloading"]),
	loadWatchById,
	loadWatchByTopicUrl: watch.loadByTopicUrl,
	saveWatch: watch.save,
	deleteWatch,
	loadTarget: async (record) =>
		record.titleId
			? buildWaitingTarget(await getTitleRu(record.titleId), record)
			: null,
	searchTracker,
	loadRules: loadWatchlistSettings,
	addToEngine: addFromTracker,
	listTopicTorrents,
	recordEvent: watch.recordEvent,
	now: watch.now,
});

export const waitingSearch = {
	...search,
	/** Finished films, then everything else that is over (see `watch/completion.ts`). */
	async syncDownloads(): Promise<{ completed: number }> {
		const films = await search.syncDownloads();
		const others = await completion.run();
		return { completed: films.completed + others.completed };
	},
};

export const watchlist = createWatchlist({
	getTitle: getTitleRu,
	loadWatchByTitleId: watch.loadByTitleId,
	loadWatchById,
	listWatchlistRecords,
	saveWatch: watch.save,
	deleteWatch,
	listTopicTorrents,
	listEngineTorrents,
	checkWaiting: (watchId) => waitingSearch.checkOne(watchId),
	checkTracking: (target) => titleModule.checkTopic(target),
	loadRules: loadWatchlistSettings,
	loadLastSearchStart,
	fetchSchedule: fetchTitleSchedule,
	listRecentEvents: listRecentWatchEvents,
	listHistory: listWatchHistory,
	recordEvent: watch.recordEvent,
	linkTopic: (topicId, titleId) => upsertLink(`topic:${topicId}`, titleId),
	now: watch.now,
	newId: () => crypto.randomUUID(),
});

export const tmdbBrowse = createTmdbBrowse({
	resolveCredentials: resolveTmdbCredentials,
});

export const relatedTitles = createRelatedTitles({
	isConfigured: async () => (await resolveTmdbCredentials()) !== undefined,
	fetchJson: async <T>(path: string, language: string) => {
		const credentials = await resolveTmdbCredentials();
		return credentials ? fetchTmdbJson<T>(path, credentials, language) : null;
	},
});

export const titleLibrary = createTitleLibrary({
	listHeldTorrents,
	loadAllLinks,
	listTitledWatches,
	listTopicTorrents,
	listEngineTorrents,
});

export const titleStatuses = createTitleStatuses({
	transferLinks: () => titleModule.transferLinks(),
	listTopicTorrents,
	listWatches: listWatchlistRecords,
});

export { createFetchTmdbMeta } from "./fetch-tmdb-meta";
export { parseTitleId } from "./title";
export { extractTopicId, normalizeTopicId } from "./topic-tag";
export type { WaitingSearchRun } from "./waiting-search";
export { isWithinNightlyWindow } from "./watch/nightly-worker";
export { seasonAfter } from "./watch/title-schedule";
export type { WatchlistItem } from "./watchlist";
export {
	createTitleModule,
	fetchTitleSchedule,
	getTitleWatchFeed,
	listWatchedTitles,
	listWatchesByState,
	listWatchlistRecords,
	nightlyWorker,
	TitleAddError,
	TitleLinkError,
	TitleWatchError,
	WatchlistError,
};
