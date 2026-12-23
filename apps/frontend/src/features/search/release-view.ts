import {
	parseTorrentId,
	type TrackerSource,
} from "@brotracker/rutracker-ts/tracker/torrent-id";

import type { TorrentSearchHit } from "#/shared/lib/trpc-subscription";

import { RELEASE_KINDS, type ReleaseKind, releaseKind } from "./release-kind";
import { QUALITIES, type ReleaseFilters } from "./search-params";

/** A release as the search page shows it. */
export type Release = TorrentSearchHit & {
	/** The table's row type wants an index signature. */
	[key: string]: unknown;
	kind: ReleaseKind;
	source: TrackerSource;
};

export type ReleaseSort = NonNullable<ReleaseFilters["sort"]>;

/** Caches what is worked out per release while a search keeps updating. */
export function toRelease(hit: TorrentSearchHit): Release {
	return {
		...hit,
		kind: releaseKind(hit),
		source: parseTorrentId(hit.torrentId).source,
	};
}

/** Milliseconds, 0 when the tracker's date couldn't be read. */
export function releaseTime(release: Pick<Release, "date">): number {
	const time = new Date(release.date).getTime();
	return Number.isNaN(time) ? 0 : time;
}

const COMPARE: Record<ReleaseSort, (a: Release, b: Release) => number> = {
	seeds: (a, b) => b.seeds - a.seeds,
	newest: (a, b) => releaseTime(b) - releaseTime(a),
	largest: (a, b) => b.size - a.size,
	smallest: (a, b) => a.size - b.size,
};

/** Without `sort` the order stays the server's: best quality first. */
export function sortReleases(
	releases: Release[],
	sort: ReleaseSort | undefined,
): Release[] {
	return sort ? [...releases].sort(COMPARE[sort]) : releases;
}

export function filterReleases(
	releases: Release[],
	{ kind, quality, tracker, alive }: ReleaseFilters,
): Release[] {
	return releases.filter(
		(release) =>
			(!kind || release.kind === kind) &&
			(!quality || release.resolution === quality) &&
			(!tracker || release.source === tracker) &&
			(!alive || release.seeds > 0),
	);
}

export function hasFilters({
	kind,
	quality,
	tracker,
	alive,
}: ReleaseFilters): boolean {
	return Boolean(kind || quality || tracker || alive);
}

/** Filter choices that would find something, in a fixed order, with counts. */
export function filterChoices(releases: Release[]) {
	const count = <T extends string>(
		values: readonly T[],
		valueOf: (release: Release) => T | null,
	) =>
		values
			.map((value) => ({
				value,
				count: releases.filter((one) => valueOf(one) === value).length,
			}))
			.filter((choice) => choice.count > 0);

	return {
		kinds: count(RELEASE_KINDS, (one) => one.kind),
		qualities: count(QUALITIES, (one) => one.resolution),
		trackers: [...new Set(releases.map((one) => one.source))],
		hasDead: releases.some((one) => one.seeds === 0),
	};
}

/** Table headers: each click takes the next order, then back to the best first. */
const COLUMN_SORTS = {
	seeds: ["seeds"],
	size: ["largest", "smallest"],
	date: ["newest"],
} as const satisfies Record<string, readonly ReleaseSort[]>;

export type SortColumn = keyof typeof COLUMN_SORTS;

export function isSortColumn(key: string): key is SortColumn {
	return key in COLUMN_SORTS;
}

export function nextColumnSort(
	column: SortColumn,
	current: ReleaseSort | undefined,
): ReleaseSort | undefined {
	const sorts: readonly ReleaseSort[] = COLUMN_SORTS[column];
	// Not this column's sort: index -1, so the first one.
	return sorts[current ? sorts.indexOf(current) + 1 : 0];
}

export function columnSortState(
	sort: ReleaseSort | undefined,
): { sortKey: SortColumn; direction: "ascending" | "descending" }[] {
	switch (sort) {
		case undefined:
			return [];
		case "seeds":
			return [{ sortKey: "seeds", direction: "descending" }];
		case "newest":
			return [{ sortKey: "date", direction: "descending" }];
		case "largest":
			return [{ sortKey: "size", direction: "descending" }];
		case "smallest":
			return [{ sortKey: "size", direction: "ascending" }];
	}
}
