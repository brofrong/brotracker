import type { AppRouter } from "@brotracker/backend/appRouter";
import type { inferRouterOutputs } from "@trpc/server";

export type CleanupOverview =
	inferRouterOutputs<AppRouter>["plex"]["cleanup"]["list"];
export type CleanupItem = CleanupOverview["items"][number];

export type CleanupGroups = {
	/** Enough of the ready ones to have the wanted space free, in the order they go. */
	next: CleanupItem[];
	/** May go too, but there is no need yet. */
	ready: CleanupItem[];
	/** Watched too recently, or somebody is in the middle of it. */
	early: CleanupItem[];
	kept: CleanupItem[];
	/** Bytes that stay missing even after `next` is gone. */
	stillMissing: number;
};

export function groupCleanup({
	items,
	freeBytes,
	minFreeBytes,
}: Pick<
	CleanupOverview,
	"items" | "freeBytes" | "minFreeBytes"
>): CleanupGroups {
	const groups: CleanupGroups = {
		next: [],
		ready: [],
		early: [],
		kept: [],
		stillMissing: 0,
	};
	let missing = freeBytes === null ? 0 : minFreeBytes - freeBytes;
	for (const item of items) {
		if (item.isKept) {
			groups.kept.push(item);
		} else if (!item.isReady) {
			groups.early.push(item);
		} else if (missing > 0) {
			groups.next.push(item);
			missing -= item.bytes;
		} else {
			groups.ready.push(item);
		}
	}
	groups.stillMissing = Math.max(0, missing);
	groups.early.sort((a, b) => a.availableAt - b.availableAt);
	return groups;
}

export function totalBytes(items: readonly CleanupItem[]): number {
	return items.reduce((sum, { bytes }) => sum + bytes, 0);
}

/** "1", "1–3", "1, 3–4" for the seasons of a torrent. */
export function seasonRanges(seasons: readonly number[]): string {
	const ranges: Array<[number, number]> = [];
	for (const season of seasons) {
		const last = ranges.at(-1);
		if (last && season === last[1] + 1) last[1] = season;
		else ranges.push([season, season]);
	}
	return ranges
		.map(([from, to]) => (from === to ? String(from) : `${from}–${to}`))
		.join(", ");
}
