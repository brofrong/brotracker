import type {
	CheckResult,
	RecordWatchEventInput,
	TitleWatchRecord,
	TopicMeta,
	WatchState,
} from "./check-topic-now";
import type {
	ProcessWatchTaskResult,
	WatchTask,
	WatchTaskTrigger,
} from "./process-watch-task";
import type { EngineTorrentSummary } from "./sync-watches-from-engine";
import type { TitleWatchEvent, WatchHistoryEvent } from "./title-watch-event";

export type WatchStore = {
	loadById: (id: string) => Promise<TitleWatchRecord | null>;
	loadByTopicUrl: (topicUrl: string) => Promise<TitleWatchRecord | null>;
	loadByTitleId: (titleId: string) => Promise<TitleWatchRecord | null>;
	/** Upserts on `id`. */
	save: (record: TitleWatchRecord) => Promise<void>;
	delete: (id: string) => Promise<void>;
	listByState: (states: WatchState[]) => Promise<TitleWatchRecord[]>;
	/** titleId set and watch <> 'off', newest first. */
	listWatchlist: () => Promise<TitleWatchRecord[]>;
	isIgnoredTopic?: (topicUrl: string) => Promise<boolean>;
	listTracking: () => Promise<{ topicUrl: string; titleId: string | null }[]>;
	appendEvent: (event: WatchHistoryEvent) => Promise<void>;
	listRecentEvents: (limit: number) => Promise<TitleWatchEvent[]>;
	createTask: (input: {
		topicUrl: string;
		titleId: string | null;
		trigger: WatchTaskTrigger;
	}) => Promise<WatchTask>;
	loadTask: (id: string) => Promise<WatchTask | null>;
	saveTask: (task: WatchTask) => Promise<void>;
	hasPending: (topicUrl: string) => Promise<boolean>;
	listPendingIds: () => Promise<string[]>;
};

export type WatchTransfers = {
	listEngineTorrents: () => Promise<EngineTorrentSummary[]>;
	replaceTorrent: (input: {
		topicId: string;
		torrentBytes: Uint8Array;
	}) => Promise<void>;
	getSeriesPath: () => Promise<string | null>;
};

export type WatchTracker = {
	fetchTorrentBytes: (torrentFileUrl: string) => Promise<Uint8Array>;
	fetchTopicMeta: (topicUrl: string) => Promise<TopicMeta>;
};

export type WatchDeps = {
	store: WatchStore;
	transfers: WatchTransfers;
	tracker: WatchTracker;
	isCompletePack: (torrentName: string) => boolean;
	now: () => string;
};

export type Watch = {
	/** Explicit sync from engine topic ids/paths — not called from Title.get. */
	syncFromEngine: () => Promise<{ upserted: number }>;
	processTask: (taskId: string) => Promise<ProcessWatchTaskResult>;
	checkTopicNow: (input: { topicUrl: string }) => Promise<CheckResult>;
	enqueueTask: (input: {
		topicUrl: string;
		titleId: string | null;
		trigger: WatchTaskTrigger;
	}) => Promise<WatchTask>;
	enqueueNightly: () => Promise<{ enqueued: number }>;
	listPendingTaskIds: () => Promise<string[]>;
	loadByTopicUrl: (topicUrl: string) => Promise<TitleWatchRecord | null>;
	loadByTitleId: (titleId: string) => Promise<TitleWatchRecord | null>;
	save: (record: TitleWatchRecord) => Promise<void>;
	isCompletePack: (torrentName: string) => boolean;
	now: () => string;
	listRecentEvents: (limit: number) => Promise<TitleWatchEvent[]>;
	/** Maps feed inputs into store.appendEvent (id + createdAt stamped here). */
	recordEvent: (event: RecordWatchEventInput) => Promise<void>;
};

export type {
	CheckResult,
	RecordWatchEventInput,
	TitleWatchRecord,
	TopicMeta,
	WaitingOutcome,
	WatchState,
} from "./check-topic-now";
export type {
	ProcessWatchTaskResult,
	WatchTask,
	WatchTaskTrigger,
} from "./process-watch-task";
export type { EngineTorrentSummary } from "./sync-watches-from-engine";
export type { TitleWatchEvent, TitleWatchEventKind } from "./title-watch-event";
