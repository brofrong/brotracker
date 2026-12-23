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
import {
	classifyTrackerError,
	errorMessage,
	type TrackerErrorCode,
	type TrackerFailure,
} from "../torrent/tracker-error";
import {
	type CatalogDeps,
	type CatalogSearchResult,
	storeTrackerResults,
	type StoreTrackerResultsDeps,
	toCatalogResults,
} from "./catalog";

/** What one tracker is doing in a live search. */
export type TrackerSearchState = { source: TrackerSource } & (
	| { status: "searching" }
	| { status: "done"; found: number }
	| { status: "failed"; code: TrackerErrorCode; message: string }
);

/**
 * The whole search as of now, not a delta: a client that reconnects just takes
 * the next snapshot and is up to date.
 */
export type LiveSearchSnapshot<T = CatalogSearchResult> = {
	/** Every enabled tracker; empty when none is enabled. */
	sources: TrackerSearchState[];
	/**
	 * Best quality first: fresh results of the trackers that answered, cached
	 * ones of the trackers that have not (or failed).
	 */
	results: T[];
};

export type LiveSearchControl = {
	/** Ends the stream; tracker searches already running still fill the cache. */
	signal?: AbortSignal | undefined;
	/** Ask trackers that failed a moment ago again. */
	retryFailed?: boolean | undefined;
};

export type TrackerAnswer =
	| { ok: true; results: SearchResult[] }
	| { ok: false; failure: TrackerFailure };

export type LiveSearchDeps = StoreTrackerResultsDeps &
	Pick<CatalogDeps, "normalizeTitle" | "searchLocal"> & {
		listTrackers: () => Promise<TrackerSource[]>;
		searchTracker: (
			source: TrackerSource,
			query: string,
			options: Partial<SearchOptions>,
			control: { retryFailed: boolean },
		) => Promise<TrackerAnswer>;
	};

/**
 * Lets trackers that already have their answer (page reopened, connection
 * restored) into the first snapshot, so the counter doesn't jump.
 */
const FIRST_SNAPSHOT_GRACE_MS = 100;

type Settled = {
	state: TrackerSearchState;
	/** `null` when the tracker failed. */
	results: CatalogSearchResult[] | null;
};

export function createLiveSearch(deps: LiveSearchDeps) {
	/** Never rejects: whatever goes wrong is this tracker's failure. */
	async function searchSource(
		source: TrackerSource,
		query: string,
		options: Partial<SearchOptions>,
		retryFailed: boolean,
	): Promise<Settled> {
		try {
			const answer = await deps.searchTracker(source, query, options, {
				retryFailed,
			});
			if (!answer.ok) {
				const { code, message } = answer.failure;
				return {
					state: { source, status: "failed", code, message },
					results: null,
				};
			}
			const results = await storeTrackerResults(deps, answer.results);
			return {
				state: { source, status: "done", found: results.length },
				results,
			};
		} catch (error) {
			const message = errorMessage(error);
			return {
				state: {
					source,
					status: "failed",
					code: classifyTrackerError(message),
					message,
				},
				results: null,
			};
		}
	}

	return async function* searchLive(
		query: string,
		options: Partial<SearchOptions>,
		control: LiveSearchControl = {},
	): AsyncGenerator<LiveSearchSnapshot> {
		const { signal, retryFailed = false } = control;
		const sources = await deps.listTrackers();

		const settled = new Map<TrackerSource, Settled>();
		const running = new Map(
			sources.map((source) => [
				source,
				searchSource(source, query, options, retryFailed).then((result) => {
					settled.set(source, result);
					running.delete(source);
				}),
			]),
		);

		const cached = await deps.searchLocal(deps.normalizeTitle(query));

		/** A tracker's own answer replaces its cached rows; a disabled one has none. */
		const isCacheShown = (hit: LocalCatalogHit, enabled: TrackerSource[]) => {
			if (enabled.length === 0) {
				return true;
			}
			const { source } = parseTorrentId(hit.torrentId);
			return enabled.includes(source) && !settled.get(source)?.results;
		};

		const snapshot = (): LiveSearchSnapshot => {
			const fresh = [...settled.values()].flatMap((s) => s.results ?? []);
			const freshIds = new Set(fresh.map((r) => r.torrentId));
			return {
				sources: sources.map(
					(source) =>
						settled.get(source)?.state ?? { source, status: "searching" },
				),
				results: [
					...fresh,
					...toCatalogResults(
						cached.filter(
							(hit) =>
								!freshIds.has(hit.torrentId) && isCacheShown(hit, sources),
						),
						deps.publicUrl,
					),
				].sort(compareTorrentQuality),
			};
		};

		await untilAborted(signal, [
			Promise.all(running.values()),
			Bun.sleep(FIRST_SNAPSHOT_GRACE_MS),
		]);

		while (!signal?.aborted) {
			const shown = settled.size;
			yield snapshot();
			if (running.size === 0 && shown === settled.size) {
				return;
			}
			if (shown === settled.size) {
				await untilAborted(signal, [...running.values()]);
			}
		}
	};
}

/** Resolve with the first of `promises`, or as soon as `signal` aborts. */
async function untilAborted(
	signal: AbortSignal | undefined,
	promises: Promise<unknown>[],
): Promise<void> {
	if (!signal) {
		await Promise.race(promises);
		return;
	}
	if (signal.aborted) {
		return;
	}
	let onAbort = () => {};
	const aborted = new Promise<void>((resolve) => {
		onAbort = resolve;
	});
	signal.addEventListener("abort", onAbort, { once: true });
	try {
		await Promise.race([aborted, ...promises]);
	} finally {
		signal.removeEventListener("abort", onAbort);
	}
}
