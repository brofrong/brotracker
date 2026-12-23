import type { LiveTransfer } from "#/shared/lib/trpc-subscription";

/** Orders of the phone's list; the detailed table sorts by its own headers. */
export const SORTS = ["added", "name", "size", "speed", "progress"] as const;
export type TorrentSort = (typeof SORTS)[number];
export const DEFAULT_SORT: TorrentSort = "added";

type Sortable = Pick<
	LiveTransfer,
	"addedOn" | "downloadSpeed" | "name" | "progress" | "size" | "uploadSpeed"
>;

const COMPARE: Record<
	TorrentSort,
	(left: Sortable, right: Sortable, locale: string) => number
> = {
	added: (left, right) => right.addedOn - left.addedOn,
	name: (left, right, locale) => left.name.localeCompare(right.name, locale),
	size: (left, right) => right.size - left.size,
	speed: (left, right) =>
		right.downloadSpeed +
		right.uploadSpeed -
		left.downloadSpeed -
		left.uploadSpeed,
	// The least finished first: those are the ones being waited for.
	progress: (left, right) => left.progress - right.progress,
};

export function sortTorrents<T extends Sortable>(
	torrents: readonly T[],
	sort: TorrentSort,
	locale: string,
): T[] {
	return [...torrents].sort((left, right) =>
		COMPARE[sort](left, right, locale),
	);
}
