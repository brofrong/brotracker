import type {
	TitleSchedule,
	TitleWatchWaitingOutcome,
	WaitingFindings,
	WantedRelease,
} from "../../db/title/title-watch.schema";
import type { TitleKind } from "../title.types";
import { extractTopicId } from "../topic-tag";
import type { EpisodeProgress } from "./episode-progress";
import type { WatchHistoryEventKind } from "./title-watch-event";
import {
	fingerprintsEqual,
	hashTorrentBytes,
	type TorrentFingerprint,
} from "./torrent-fingerprint";

export type WatchState =
	"waiting" | "downloading" | "tracking" | "paused" | "completed" | "off";

/** Why the last waiting search didn't pick a release. */
export type WaitingOutcome = TitleWatchWaitingOutcome;

/** One TitleWatch per Title; `topicUrl` is attached once a release is found. */
export type TitleWatchRecord = {
	id: string;
	topicUrl: string | null;
	titleId: string | null;
	kind: TitleKind | null;
	watch: WatchState;
	source: "auto-qb" | "manual";
	season: number | null;
	titleName: string | null;
	poster: string | null;
	year: number | null;
	size: number | null;
	registeredAt: string | null;
	contentHash: string | null;
	qbHash: string | null;
	lastCheckedAt: string | null;
	lastChangedAt: string | null;
	lastError: string | null;
	waitingOutcome: WaitingOutcome | null;
	waitingOutcomeDetail: string | null;
	createdAt: string;
} & WatchDetails;

export type WatchDetails = {
	/** The person's own rules for this Title; null = the general rules. */
	wanted: WantedRelease | null;
	/** Topics never to pick again (the release the person already has). */
	ignoredTopics: string[];
	/** Tracker title of the attached release. */
	releaseTitle: string | null;
	/** What the last waiting search saw. */
	findings: WaitingFindings | null;
	schedule: TitleSchedule | null;
	/** Episodes downloaded out of the season total. */
	episodes: EpisodeProgress | null;
	/** When the attached series pack was seen complete and fully downloaded. */
	packDownloadedAt: string | null;
	/** Null on rows completed before this was recorded. */
	completedBy: "auto" | "user" | null;
	/** Brought back by the person: never completed automatically again. */
	keepWatching: boolean;
};

/** Details of a watch nothing is known about yet. */
export const NO_WATCH_DETAILS: WatchDetails = {
	wanted: null,
	ignoredTopics: [],
	releaseTitle: null,
	findings: null,
	schedule: null,
	episodes: null,
	packDownloadedAt: null,
	completedBy: null,
	keepWatching: false,
};

export type CheckResult =
	| { status: "unchanged"; checkedAt: string }
	| {
			status: "updated";
			checkedAt: string;
			previousSize: number;
			newSize: number;
			applied: boolean;
	  }
	| { status: "failed"; checkedAt: string; message: string };

export type TopicMeta = {
	size: number;
	registeredAt: string | null;
	torrentFileUrl: string;
};

export type RecordWatchEventInput = {
	titleId: string | null;
	topicUrl: string | null;
	kind: WatchHistoryEventKind;
	message: string | null;
	previousSize?: number;
	newSize?: number;
};

/** Emits a feed event for #13's home widget; failures here must never break the check flow. */
export type RecordWatchEvent = (event: RecordWatchEventInput) => Promise<void>;

export type CheckTopicNowDeps = {
	loadWatch: (topicUrl: string) => Promise<TitleWatchRecord | null>;
	saveWatch: (record: TitleWatchRecord) => Promise<void>;
	fetchTorrentBytes: (torrentFileUrl: string) => Promise<Uint8Array>;
	fetchTopicMeta: (topicUrl: string) => Promise<TopicMeta>;
	replaceTorrent: (input: {
		topicId: string;
		torrentBytes: Uint8Array;
	}) => Promise<void>;
	now: () => string;
	/** Optional so callers (and older tests) that don't care about the feed keep working. */
	recordEvent?: RecordWatchEvent;
};

async function tryRecordEvent(
	recordEvent: RecordWatchEvent | undefined,
	event: RecordWatchEventInput,
): Promise<void> {
	if (!recordEvent) {
		return;
	}
	try {
		await recordEvent(event);
	} catch {
		// best-effort; feed recording must not break the check flow
	}
}

function recordFingerprint(record: TitleWatchRecord): TorrentFingerprint {
	return {
		size: record.size ?? 0,
		registeredAt: record.registeredAt,
		contentHash: record.contentHash,
	};
}

export async function checkTopicNow(
	input: { topicUrl: string },
	deps: CheckTopicNowDeps,
): Promise<CheckResult> {
	const checkedAt = deps.now();
	const existing = await deps.loadWatch(input.topicUrl);
	if (!existing) {
		return {
			status: "failed",
			checkedAt,
			message: "Follow не найден для этого topic",
		};
	}

	/**
	 * Fetching takes a while: patch the row as it is now, so a pause, a
	 * completion or a removal made meanwhile is not undone.
	 */
	async function patchCurrent(patch: Partial<TitleWatchRecord>): Promise<void> {
		const current = await deps.loadWatch(input.topicUrl);
		if (current) {
			await deps.saveWatch({ ...current, ...patch });
		}
	}

	try {
		const topicId = extractTopicId(input.topicUrl);
		if (!topicId) {
			throw new Error("Некорректный topic URL");
		}

		const meta = await deps.fetchTopicMeta(input.topicUrl);
		const bytes = await deps.fetchTorrentBytes(meta.torrentFileUrl);
		const contentHash = await hashTorrentBytes(bytes);
		const current: TorrentFingerprint = {
			size: meta.size || existing.size || bytes.byteLength,
			registeredAt: meta.registeredAt ?? existing.registeredAt,
			contentHash,
		};

		const previous = recordFingerprint(existing);
		const hasBaseline = Boolean(existing.contentHash);

		if (!hasBaseline) {
			await patchCurrent({
				size: current.size,
				registeredAt: current.registeredAt,
				contentHash: current.contentHash,
				lastCheckedAt: checkedAt,
				lastError: null,
			});
			return { status: "unchanged", checkedAt };
		}

		if (fingerprintsEqual(previous, current)) {
			await patchCurrent({
				lastCheckedAt: checkedAt,
				lastError: null,
			});
			return { status: "unchanged", checkedAt };
		}

		await deps.replaceTorrent({
			topicId,
			torrentBytes: bytes,
		});

		const previousSize = existing.size ?? 0;
		await patchCurrent({
			size: current.size,
			registeredAt: current.registeredAt,
			contentHash: current.contentHash,
			qbHash: null,
			lastCheckedAt: checkedAt,
			lastChangedAt: checkedAt,
			lastError: null,
			// New content: the pack has to download before it counts again.
			packDownloadedAt: null,
		});

		await tryRecordEvent(deps.recordEvent, {
			titleId: existing.titleId,
			topicUrl: input.topicUrl,
			kind: "torrent-updated",
			message: null,
			previousSize,
			newSize: current.size,
		});

		return {
			status: "updated",
			checkedAt,
			previousSize,
			newSize: current.size,
			applied: true,
		};
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		await patchCurrent({
			lastCheckedAt: checkedAt,
			lastError: message,
		});
		await tryRecordEvent(deps.recordEvent, {
			titleId: existing.titleId,
			topicUrl: input.topicUrl,
			kind: "check-failed",
			message,
		});
		return { status: "failed", checkedAt, message };
	}
}
