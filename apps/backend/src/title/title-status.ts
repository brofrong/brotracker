import type { WatchState } from "./watch/check-topic-now";

export type TitleStatus = "downloaded" | "downloading" | "waiting";

/** What the user already has or awaits for a Title, for poster cards. */
export type TitleStatusView = {
	status: TitleStatus;
	/** 0–1 while downloading; `null` otherwise or when the engine doesn't know. */
	progress: number | null;
};

export type TitleStatusDeps = {
	/** `titleModule.transferLinks`: engine hash → Title id. */
	transferLinks: () => Promise<{ links: Record<string, string> }>;
	listTopicTorrents: () => Promise<Array<{ hash: string; progress: number }>>;
	listWatches: () => Promise<
		Array<{ titleId: string | null; watch: WatchState }>
	>;
};

/** A tracked series says nothing about files: its status comes from the engine. */
const STATUS_BY_WATCH: Partial<Record<WatchState, TitleStatus>> = {
	waiting: "waiting",
	downloading: "downloading",
	completed: "downloaded",
};

/**
 * Status per Title id. A linked Transfer wins over the watch, an unfinished
 * Transfer wins over a finished one. Titles with neither are absent.
 */
export function createTitleStatuses(deps: TitleStatusDeps) {
	async function loadTransfers() {
		try {
			const [{ links }, torrents] = await Promise.all([
				deps.transferLinks(),
				deps.listTopicTorrents(),
			]);
			return torrents.flatMap(({ hash, progress }) => {
				const titleId = links[hash];
				return titleId ? [{ titleId, progress }] : [];
			});
		} catch {
			return []; // engine down: the watches still say something
		}
	}

	return async (): Promise<Record<string, TitleStatusView>> => {
		const [transfers, watches] = await Promise.all([
			loadTransfers(),
			deps.listWatches(),
		]);

		const statuses: Record<string, TitleStatusView> = {};
		// Newest watch first, so an older row never overrides it.
		for (const { titleId, watch } of watches) {
			const status = STATUS_BY_WATCH[watch];
			if (titleId && status) {
				statuses[titleId] ??= { status, progress: null };
			}
		}

		const progressByTitle = new Map<string, number>();
		for (const { titleId, progress } of transfers) {
			progressByTitle.set(
				titleId,
				Math.min(progress, progressByTitle.get(titleId) ?? 1),
			);
		}
		for (const [titleId, progress] of progressByTitle) {
			statuses[titleId] =
				progress < 1
					? { status: "downloading", progress }
					: { status: "downloaded", progress: null };
		}
		return statuses;
	};
}
