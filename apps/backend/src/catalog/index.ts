import type { TrackerSource } from "@brotracker/rutracker-ts/tracker/torrent-id";
import type {
	SearchOptions,
	SearchPage,
	SearchResult,
} from "@brotracker/rutracker-ts/tracker/tracker-interface";
import { inArray } from "drizzle-orm";

import { db } from "../db/db";
import { torrents } from "../db/torrent/torrent.schema";
import { publicUrl } from "../storage/s3";
import { enqueueCoverFetch } from "../torrent/cover.queue";
import { normalizeTitle } from "../torrent/title-norm";
import {
	listRecent,
	searchLocal,
	upsertFromTracker,
} from "../torrent/torrent.repository";
import { getTracker, listEnabledTrackers } from "../torrent/torrent.tracker";
import {
	classifyTrackerError,
	errorMessage,
	type TrackerFailure,
} from "../torrent/tracker-error";
import { logger } from "../utils/logger";
import { createCatalog } from "./catalog";
import { createLiveSearch } from "./live-search";
import {
	createSearchPool,
	rejectAfter,
	withDeadline,
} from "./tracker-search-pool";

/** How long a finished tracker search answers the same query (UI polling). */
const SEARCH_REUSE_MS = 30_000;
/** Reopening a page within this time shows the last answer, not a new search. */
const LIVE_SEARCH_REUSE_MS = 5 * 60_000;
/**
 * A tracker that has to solve Cloudflare (up to 135s) and log in is slow but
 * alive; past this it counts as failed, so nothing waits for it forever.
 */
const SEARCH_LIMIT_MS = 180_000;

type TrackerAttempt =
	| { source: TrackerSource; ok: true; page: SearchPage }
	| { source: TrackerSource; ok: false; reason: unknown };

const searchPool = createSearchPool<TrackerAttempt>({
	ttlMs: SEARCH_REUSE_MS,
	retainMs: LIVE_SEARCH_REUSE_MS,
	now: Date.now,
});

async function askTracker(
	source: TrackerSource,
	query: string,
	options: Partial<SearchOptions>,
): Promise<SearchPage> {
	const tracker = await getTracker(source);
	const page = await tracker.search(query, options);
	if (page.isErr()) {
		throw page.error;
	}
	return page.value;
}

function searchOneTracker(
	source: TrackerSource,
	query: string,
	options: Partial<SearchOptions>,
	ttlFor?: (attempt: TrackerAttempt) => number,
): Promise<TrackerAttempt> {
	const key = JSON.stringify([source, query, options]);
	return searchPool.run(
		key,
		async () => {
			try {
				const page = await rejectAfter(
					askTracker(source, query, options),
					SEARCH_LIMIT_MS,
				);
				return { source, ok: true, page };
			} catch (reason) {
				return { source, ok: false, reason };
			}
		},
		ttlFor,
	);
}

function toTrackerFailure(
	source: TrackerSource,
	reason: unknown,
	query: string,
): TrackerFailure {
	const message = errorMessage(reason);
	const code = classifyTrackerError(message);
	logger.error(
		{ source, code, err: message, query },
		"torrent search: tracker failed",
	);
	return { source, code, message };
}

async function loadImageKeys(
	torrentIds: string[],
): Promise<Map<string, string | null>> {
	const map = new Map<string, string | null>();
	if (torrentIds.length === 0) {
		return map;
	}

	const rows = await db
		.select({
			torrentId: torrents.torrentId,
			imageKey: torrents.imageKey,
		})
		.from(torrents)
		.where(inArray(torrents.torrentId, torrentIds));

	for (const row of rows) {
		map.set(row.torrentId, row.imageKey);
	}
	return map;
}

const cache = {
	normalizeTitle,
	searchLocal,
	upsertFromTracker,
	loadImageKeys,
	publicUrl,
	enqueueCoverFetch: (ids: string[]) => {
		void enqueueCoverFetch(ids);
	},
};

const searchCatalog = createCatalog({
	...cache,
	listRecent,
	searchTracker: async (query, options, control) => {
		const sources = await listEnabledTrackers();
		if (sources.length === 0) {
			logger.error({ query }, "torrent search: no enabled trackers");
			return { status: "unavailable" };
		}

		const settled = await Promise.all(
			sources.map(async (source) => ({
				source,
				attempt: await withDeadline(
					searchOneTracker(source, query, options),
					control?.deadlineMs,
				),
			})),
		);

		const pending: TrackerSource[] = [];
		const attempts: TrackerAttempt[] = [];
		for (const { source, attempt } of settled) {
			if (attempt.done) {
				attempts.push(attempt.value);
			} else {
				pending.push(source);
			}
		}
		if (pending.length > 0) {
			logger.info({ query, pending }, "torrent search: trackers still running");
		}

		const results: SearchResult[] = [];
		const failures: TrackerFailure[] = [];
		let firstError: Error | null = null;
		let totalResults: number | null = 0;
		let allTotalsNumeric = true;

		for (const attempt of attempts) {
			if (attempt.ok) {
				results.push(...attempt.page.results);
				const total = attempt.page.totalResults;
				if (total == null) {
					allTotalsNumeric = false;
				} else if (allTotalsNumeric) {
					totalResults = (totalResults ?? 0) + total;
				}
				continue;
			}

			const { source, reason } = attempt;
			const failure = toTrackerFailure(source, reason, query);
			failures.push(failure);
			firstError ??=
				reason instanceof Error ? reason : new Error(failure.message);
		}

		if (firstError && failures.length === sources.length) {
			return { status: "error", error: firstError, failures };
		}

		return {
			status: "ok",
			results,
			totalResults: allTotalsNumeric ? totalResults : null,
			failures,
			pending,
		};
	},
});

const searchLive = createLiveSearch({
	...cache,
	listTrackers: listEnabledTrackers,
	searchTracker: async (source, query, options, { retryFailed }) => {
		const attempt = await searchOneTracker(source, query, options, (last) => {
			if (last.ok) {
				return LIVE_SEARCH_REUSE_MS;
			}
			return retryFailed ? 0 : SEARCH_REUSE_MS;
		});
		return attempt.ok
			? { ok: true, results: attempt.page.results }
			: { ok: false, failure: toTrackerFailure(source, attempt.reason, query) };
	},
});

export const catalog = { ...searchCatalog, searchLive };

export type {
	CatalogRefreshResponse,
	CatalogSearchResponse,
	CatalogSearchResult,
} from "./catalog";
export type {
	LiveSearchControl,
	LiveSearchSnapshot,
	TrackerSearchState,
} from "./live-search";
