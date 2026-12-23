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
};

export type TrackerSearchOutcome =
	| {
			status: "ok";
			results: SearchResult[];
			totalResults: number | null;
			failures: TrackerFailure[];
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
	) => Promise<TrackerSearchOutcome>;
	upsertFromTracker: (results: SearchResult[]) => Promise<void>;
	loadImageKeys: (torrentIds: string[]) => Promise<Map<string, string | null>>;
	publicUrl: (key: string) => string;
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
	"upsertFromTracker" | "loadImageKeys" | "publicUrl"
>;

/** Cache tracker results and attach known covers (`torrent.covers` gets the rest). */
export async function storeTrackerResults(
	deps: StoreTrackerResultsDeps,
	results: SearchResult[],
): Promise<CatalogSearchResult[]> {
	await deps.upsertFromTracker(results);

	const imageKeyById = await deps.loadImageKeys(
		results.map((r) => r.torrentId),
	);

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

	/** Waits for every tracker; throws when none of them answered. */
	const searchRefresh = async (
		query: string,
		options: Partial<SearchOptions>,
	): Promise<CatalogRefreshResponse> => {
		const outcome = await deps.searchTracker(query, options);
		if (outcome.status === "unavailable") {
			throw new Error("Tracker unavailable");
		}
		if (outcome.status === "error") {
			throw new TrackerSearchError(outcome.error, outcome.failures);
		}

		const results = await storeTrackerResults(deps, outcome.results);
		return {
			results: results.sort(compareTorrentQuality),
			totalResults: outcome.totalResults,
			trackerFailures: outcome.failures,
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
	};
}

export type Catalog = ReturnType<typeof createCatalog>;
