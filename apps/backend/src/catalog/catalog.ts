import {
	parseTorrentId,
	type TrackerSource,
} from "@brotracker/rutracker-ts/tracker/torrent-id";
import type {
	SearchOptions,
	SearchResult,
} from "@brotracker/rutracker-ts/tracker/tracker-interface";

import { compareTorrentQuality } from "../torrent/quality-score";
import type { LocalCatalogHit } from "../torrent/torrent.types";
import type { TrackerFailure } from "../torrent/tracker-error";

export type { LocalCatalogHit } from "../torrent/torrent.types";

export type CatalogSearchResult = SearchResult & {
	imageUrl: string | null;
};

export type CatalogSearchResponse = {
	results: CatalogSearchResult[];
	totalResults: number | null;
};

export type CatalogRefreshResponse = CatalogSearchResponse & {
	/** Trackers that failed during this refresh (others may still have answered). */
	trackerFailures: TrackerFailure[];
	/**
	 * Trackers still searching after the deadline; their cached local hits are
	 * included meanwhile. Repeat the refresh to pick up their answer.
	 */
	pendingSources: TrackerSource[];
};

export type TrackerSearchControl = {
	/** Stop waiting for slow trackers after this long and report them as pending. */
	deadlineMs?: number;
};

export type TrackerSearchOutcome =
	| {
			status: "ok";
			results: SearchResult[];
			totalResults: number | null;
			failures: TrackerFailure[];
			pending?: TrackerSource[];
	  }
	| { status: "unavailable" }
	| { status: "error"; error: Error; failures: TrackerFailure[] };

/** Every enabled tracker failed; message is the first tracker's error. */
export class TrackerSearchError extends Error {
	readonly failures: TrackerFailure[];

	constructor(error: Error, failures: TrackerFailure[]) {
		super(error.message, { cause: error });
		this.name = "TrackerSearchError";
		this.failures = failures;
	}
}

export type CatalogDeps = {
	normalizeTitle: (query: string) => string;
	searchLocal: (queryNorm: string) => Promise<LocalCatalogHit[]>;
	listRecent: (limit: number) => Promise<LocalCatalogHit[]>;
	searchTracker: (
		query: string,
		options: Partial<SearchOptions>,
		control?: TrackerSearchControl,
	) => Promise<TrackerSearchOutcome>;
	upsertFromTracker: (results: SearchResult[]) => Promise<void>;
	loadImageKeys: (torrentIds: string[]) => Promise<Map<string, string | null>>;
	publicUrl: (key: string) => string;
	enqueueCoverFetch: (torrentIds: string[]) => void;
};

/** Cached rows with their cover URL. */
export function toCatalogResults(
	local: LocalCatalogHit[],
	publicUrl: CatalogDeps["publicUrl"],
): CatalogSearchResult[] {
	return local.map((hit) => ({
		torrentId: hit.torrentId,
		title: hit.title,
		category: hit.category,
		forumId: hit.forumId,
		authorId: hit.authorId,
		size: hit.size,
		seeds: hit.seeds,
		leeches: hit.leeches,
		downloads: hit.downloads,
		date: hit.date,
		torrentFileUrl: hit.torrentFileUrl,
		topicUrl: hit.topicUrl,
		hdr: hit.hdr,
		resolution: hit.resolution,
		imageUrl: hit.imageKey ? publicUrl(hit.imageKey) : null,
	}));
}

export type StoreTrackerResultsDeps = Pick<
	CatalogDeps,
	"upsertFromTracker" | "loadImageKeys" | "publicUrl" | "enqueueCoverFetch"
>;

/** Cache tracker results, attach known covers and queue the missing ones. */
export async function storeTrackerResults(
	deps: StoreTrackerResultsDeps,
	results: SearchResult[],
): Promise<CatalogSearchResult[]> {
	await deps.upsertFromTracker(results);

	const ids = results.map((r) => r.torrentId);
	const imageKeyById = await deps.loadImageKeys(ids);
	deps.enqueueCoverFetch(ids.filter((id) => !imageKeyById.get(id)));

	return results.map((r) => {
		const key = imageKeyById.get(r.torrentId) ?? null;
		return { ...r, imageUrl: key ? deps.publicUrl(key) : null };
	});
}

export function createCatalog(deps: CatalogDeps) {
	const mapLocal = (local: LocalCatalogHit[]): CatalogSearchResult[] =>
		toCatalogResults(local, deps.publicUrl);

	const search = async (query: string): Promise<CatalogSearchResponse> => {
		const local = await deps.searchLocal(deps.normalizeTitle(query));
		return {
			results: mapLocal(local),
			totalResults: local.length,
		};
	};

	/** Local hits of trackers that have not answered yet, minus fresh results. */
	const pendingLocalHits = async (
		query: string,
		pending: TrackerSource[],
		fresh: SearchResult[],
	): Promise<CatalogSearchResult[]> => {
		if (pending.length === 0) {
			return [];
		}
		const sources = new Set(pending);
		const freshIds = new Set(fresh.map((r) => r.torrentId));
		const local = await deps.searchLocal(deps.normalizeTitle(query));
		return mapLocal(
			local.filter(
				(hit) =>
					!freshIds.has(hit.torrentId) &&
					sources.has(parseTorrentId(hit.torrentId).source),
			),
		);
	};

	const searchRefresh = async (
		query: string,
		options: Partial<SearchOptions>,
		control?: TrackerSearchControl,
	): Promise<CatalogRefreshResponse> => {
		const outcome = await deps.searchTracker(query, options, control);
		if (outcome.status === "unavailable") {
			throw new Error("Tracker unavailable");
		}
		if (outcome.status === "error") {
			throw new TrackerSearchError(outcome.error, outcome.failures);
		}

		const pending = outcome.pending ?? [];
		const results: CatalogSearchResult[] = [
			...(await storeTrackerResults(deps, outcome.results)),
			...(await pendingLocalHits(query, pending, outcome.results)),
		].sort(compareTorrentQuality);

		return {
			results,
			totalResults: outcome.totalResults,
			trackerFailures: outcome.failures,
			pendingSources: pending,
		};
	};

	return {
		search,

		listRecent: async (limit: number): Promise<CatalogSearchResponse> => {
			const recent = await deps.listRecent(limit);
			return {
				results: mapLocal(recent),
				totalResults: recent.length,
			};
		},

		searchRefresh,

		/**
		 * Refresh from trackers; when every tracker fails, serve cached local hits
		 * and report why instead of failing the whole search.
		 */
		searchRefreshOrLocal: async (
			query: string,
			options: Partial<SearchOptions>,
			control?: TrackerSearchControl,
		): Promise<CatalogRefreshResponse> => {
			try {
				return await searchRefresh(query, options, control);
			} catch (error) {
				if (!(error instanceof TrackerSearchError)) {
					throw error;
				}
				const local = await search(query);
				return {
					...local,
					trackerFailures: error.failures,
					pendingSources: [],
				};
			}
		},
	};
}

export type Catalog = ReturnType<typeof createCatalog>;
