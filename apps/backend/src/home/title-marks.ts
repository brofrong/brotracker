import type { TitleWatchState } from "../db/title/title-watch.schema";

/** What the user already did with a Title, shown on its Home card. */
export type TitleMark = "downloaded" | "downloading" | "tracking" | "waiting";

const MARK_BY_WATCH: Record<TitleWatchState, TitleMark | null> = {
	waiting: "waiting",
	downloading: "downloading",
	tracking: "tracking",
	paused: "tracking",
	completed: "downloaded",
	off: null,
};

/**
 * Title id → mark. Live transfers know better than the watch state, and a
 * transfer still running outranks a finished one of the same Title.
 */
export function buildTitleMarks(input: {
	/** Newest first: the newest watch of a Title decides. */
	watches: { titleId: string | null; watch: TitleWatchState }[];
	/** Info hash → Title id. */
	links: Record<string, string>;
	torrents: { id: string; progress: number }[];
}): Record<string, TitleMark> {
	const marks: Record<string, TitleMark> = {};
	for (const { titleId, watch } of input.watches) {
		const mark = MARK_BY_WATCH[watch];
		if (titleId && mark) {
			marks[titleId] ??= mark;
		}
	}

	const live: Record<string, TitleMark> = {};
	for (const { id, progress } of input.torrents) {
		const titleId = input.links[id];
		if (!titleId) {
			continue;
		}
		if (progress < 1) {
			live[titleId] = "downloading";
		} else {
			live[titleId] ??= "downloaded";
		}
	}

	return { ...marks, ...live };
}
