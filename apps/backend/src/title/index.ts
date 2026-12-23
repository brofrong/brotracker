import type {
	CatalogSearchResult,
	LiveSearchControl,
	LiveSearchSnapshot,
} from "../catalog";
import { catalog } from "../catalog";
import { addFromTracker, engine } from "../engine/index";
import { resolveTmdbCredentials } from "../settings/provider-settings";
import { loadWatchlistSettings } from "../settings/watchlist-settings";
import { createTmdbBrowse } from "../tmdb/browse";
import { fetchTmdbJson } from "../tmdb/fetch-json";
import { logger } from "../utils/logger";
import { createListTopicTorrents } from "./engine-torrents";
import { createFetchTmdbMeta } from "./fetch-tmdb-meta";
import { createTitleLibrary } from "./library";
import { listHeldTorrents, loadRelease } from "./library.repository";
import { createDefaultRatingsPort } from "./ratings-port";
import { createRelatedTitles } from "./related";
import {
	createTitleModule,
	TitleAddError,
	TitleLinkError,
	TitleWatchError,
} from "./title";
import { loadAllLinks, upsertLink } from "./title-link.repository";
import { createTitleStatuses } from "./title-status";
import type { TitleTorrentCandidate, TitleTorrentsSearch } from "./title.types";
import { createWaitingSearch } from "./waiting-search";
import { buildWaitingTarget } from "./waiting-target";
import {
	deleteWatch,
	getTitleWatchFeed,
	listEngineTorrents,
	listTitledWatches,
	listWatchesByState,
	listWatchlistRecords,
	loadWatchById,
	nightlyWorker,
	watch,
} from "./watch";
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

export const waitingSearch = createWaitingSearch({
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
export type { WaitingSearchRun } from "./waiting-search";
export { isWithinNightlyWindow } from "./watch/nightly-worker";
export type { WatchlistItem } from "./watchlist";
export {
	createTitleModule,
	getTitleWatchFeed,
	listWatchlistRecords,
	nightlyWorker,
	TitleAddError,
	TitleLinkError,
	TitleWatchError,
	WatchlistError,
};
