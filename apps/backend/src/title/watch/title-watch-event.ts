/** Events worth telling about outside the watch itself (the Home feed). */
export const FEED_EVENT_KINDS = [
	"torrent-updated",
	"progress-changed",
	"completed",
	"check-failed",
	"download-started",
	"downloaded",
	"add-failed",
] as const;

export type TitleWatchEventKind = (typeof FEED_EVENT_KINDS)[number];

/** Everything kept in a watch's own history. */
export type WatchHistoryEventKind =
	| TitleWatchEventKind
	| "waiting-started"
	| "wanted-changed"
	/** `message` is `<WaitingOutcome>` or `<WaitingOutcome>:<detail>`. */
	| "search-result"
	/** `message` is the season number. */
	| "next-season"
	| "paused"
	| "resumed"
	/** Completed by the person. */
	| "finished"
	| "restored"
	/** Completed by the old rules although the series goes on. */
	| "reopened";

export type TitleWatchEvent<
	Kind extends WatchHistoryEventKind = TitleWatchEventKind,
> = {
	id: string;
	/** May be null if the topic isn't linked to a Title yet; feed skips these. */
	titleId: string | null;
	/** Null for events raised before a Topic is attached (e.g. add-failed while waiting). */
	topicUrl: string | null;
	kind: Kind;
	message: string | null;
	previousSize: number | null;
	newSize: number | null;
	createdAt: string;
};

export type WatchHistoryEvent = TitleWatchEvent<WatchHistoryEventKind>;

export type WatchEventStore = {
	append: (event: TitleWatchEvent) => Promise<void>;
	/** Newest first, capped at `limit`. */
	listRecent: (limit: number) => Promise<TitleWatchEvent[]>;
};

function compareNewestFirst(a: TitleWatchEvent, b: TitleWatchEvent): number {
	if (a.createdAt === b.createdAt) {
		return 0;
	}
	return a.createdAt > b.createdAt ? -1 : 1;
}

/** Reference implementation used by tests and as a safe default when no persistence is wired. */
export function createInMemoryWatchEventStore(): WatchEventStore {
	const events: TitleWatchEvent[] = [];

	return {
		async append(event) {
			events.push(event);
		},
		async listRecent(limit) {
			return [...events].sort(compareNewestFirst).slice(0, limit);
		},
	};
}
