import { logger } from "../../utils/logger";
import type { TitleKind, TopicLiveTorrent } from "../title.types";
import { extractTopicId, findTransferForTopic } from "../topic-tag";
import type {
	RecordWatchEventInput,
	TitleWatchRecord,
	WatchState,
} from "./check-topic-now";
import { tmdbTitleOf } from "./fetch-title-schedule";
import { type PackFacts, packProgress } from "./pack-progress";
import {
	isScheduleStale,
	isSeriesOver,
	type TitleSchedule,
} from "./title-schedule";

export type CompletionDeps = {
	listByState: (states: WatchState[]) => Promise<TitleWatchRecord[]>;
	loadById: (id: string) => Promise<TitleWatchRecord | null>;
	saveWatch: (record: TitleWatchRecord) => Promise<void>;
	/** Throws while TMDB is unreachable or not configured. */
	fetchSchedule: (titleId: string) => Promise<TitleSchedule>;
	/** Empty when the engine is unreachable. */
	listTopicTorrents: () => Promise<TopicLiveTorrent[]>;
	loadPack: (input: {
		hash: string;
		topicId: string;
	}) => Promise<PackFacts | null>;
	recordEvent: (event: RecordWatchEventInput) => Promise<void>;
	now: () => string;
};

export type CompletionRun = { completed: number; reopened: number };

const SCHEDULED_STATES: WatchState[] = [
	"waiting",
	"downloading",
	"tracking",
	"paused",
	"completed",
];

function kindOf(watch: TitleWatchRecord): TitleKind | null {
	return tmdbTitleOf(watch.titleId)?.kind ?? watch.kind;
}

/** Completed before the reason was recorded: by a pack's name alone, whatever TMDB says. */
function isLegacyCompleted(watch: TitleWatchRecord): boolean {
	return watch.watch === "completed" && watch.completedBy === null;
}

type Decision =
	| { type: "keep" }
	| { type: "complete" }
	/** Legacy row that is rightly completed: only note who did it. */
	| { type: "confirm" }
	| { type: "reopen" };

/** What should happen to a watch, given everything known about it. Pure. */
export function decideCompletion(input: {
	watch: TitleWatchRecord;
	/** The attached torrent finished downloading. */
	isDownloaded: boolean;
	now: string;
}): Decision {
	const { watch } = input;
	const kind = kindOf(watch);

	if (isLegacyCompleted(watch)) {
		if (kind === "films") return { type: "confirm" };
		const isOver = isSeriesOver(watch.schedule, input.now);
		if (isOver === null) return { type: "keep" };
		return { type: isOver ? "confirm" : "reopen" };
	}

	if (watch.keepWatching || watch.topicUrl === null) return { type: "keep" };

	if (kind === "films") {
		const isFollowed =
			watch.watch === "downloading" ||
			watch.watch === "tracking" ||
			watch.watch === "paused";
		return { type: isFollowed && input.isDownloaded ? "complete" : "keep" };
	}

	if (watch.watch !== "tracking" && watch.watch !== "paused") {
		return { type: "keep" };
	}
	return {
		type:
			watch.packDownloadedAt !== null &&
			isSeriesOver(watch.schedule, input.now) === true
				? "complete"
				: "keep",
	};
}

/**
 * Stops watching what is over and downloaded, and only that: films once
 * downloaded, series once TMDB says they ended and the pack is whole on disk.
 * Runs before the nightly checks are queued and on every watchlist tick.
 */
export function createCompletion(deps: CompletionDeps) {
	async function tryRecordEvent(event: RecordWatchEventInput): Promise<void> {
		try {
			await deps.recordEvent(event);
		} catch (error) {
			logger.warn(
				{
					err: error instanceof Error ? error.message : String(error),
					kind: event.kind,
				},
				"watchlist: failed to record watch event",
			);
		}
	}

	/** Saves over the row as it is now, unless it moved on to another state or Topic. */
	async function patch(
		seen: TitleWatchRecord,
		changes: Partial<TitleWatchRecord>,
	): Promise<TitleWatchRecord | null> {
		const current = await deps.loadById(seen.id);
		if (
			!current ||
			current.watch !== seen.watch ||
			current.topicUrl !== seen.topicUrl ||
			current.contentHash !== seen.contentHash ||
			current.keepWatching !== seen.keepWatching
		) {
			return null;
		}
		const next = { ...current, ...changes };
		await deps.saveWatch(next);
		return next;
	}

	async function refreshPack(
		watch: TitleWatchRecord,
		torrents: TopicLiveTorrent[],
	): Promise<{ watch: TitleWatchRecord | null; isDownloaded: boolean }> {
		const topicId = watch.topicUrl ? extractTopicId(watch.topicUrl) : null;
		const transfer = topicId ? findTransferForTopic(topicId, torrents) : null;
		// Gone from the engine: what was seen earlier still holds.
		if (!topicId || !transfer) return { watch, isDownloaded: false };
		const isDownloaded = transfer.progress >= 1;
		if (kindOf(watch) === "films") return { watch, isDownloaded };

		const facts = await deps.loadPack({ hash: transfer.hash, topicId });
		if (!facts) return { watch, isDownloaded };
		const pack = packProgress({
			facts,
			season: watch.season,
			schedule: watch.schedule,
			isDownloaded,
		});
		const packDownloadedAt = pack.isWhole
			? (watch.packDownloadedAt ?? deps.now())
			: null;
		const releaseTitle = facts.releaseTitle ?? watch.releaseTitle;
		const season = watch.season ?? pack.season;
		const isSame =
			packDownloadedAt === watch.packDownloadedAt &&
			releaseTitle === watch.releaseTitle &&
			season === watch.season &&
			pack.episodes?.have === watch.episodes?.have &&
			pack.episodes?.total === watch.episodes?.total;
		return {
			watch: isSame
				? watch
				: await patch(watch, {
						packDownloadedAt,
						releaseTitle,
						season,
						episodes: pack.episodes,
					}),
			isDownloaded,
		};
	}

	async function run(): Promise<CompletionRun> {
		const result: CompletionRun = { completed: 0, reopened: 0 };
		const watches = (await deps.listByState(SCHEDULED_STATES)).filter(
			(watch) => watch.watch !== "completed" || isLegacyCompleted(watch),
		);
		if (watches.length === 0) return result;

		const torrents = await deps.listTopicTorrents();
		let isTmdbUp = true;

		for (const listed of watches) {
			try {
				let watch: TitleWatchRecord | null = listed;
				if (
					isTmdbUp &&
					watch.titleId &&
					tmdbTitleOf(watch.titleId) &&
					isScheduleStale(watch.schedule, deps.now())
				) {
					// One failure is enough: the rest are asked on the next run.
					const schedule = await deps
						.fetchSchedule(watch.titleId)
						.catch(() => null);
					if (schedule) watch = await patch(watch, { schedule });
					else isTmdbUp = false;
				}
				if (!watch) continue;

				const pack = isLegacyCompleted(watch)
					? { watch, isDownloaded: false }
					: await refreshPack(watch, torrents);
				if (!pack.watch) continue;
				watch = pack.watch;

				const decision = decideCompletion({
					watch,
					isDownloaded: pack.isDownloaded,
					now: deps.now(),
				});
				if (decision.type === "keep") continue;
				if (decision.type === "confirm") {
					await patch(watch, { completedBy: "auto" });
					continue;
				}
				if (decision.type === "reopen") {
					if (await patch(watch, { watch: "tracking" })) {
						result.reopened += 1;
						await tryRecordEvent({
							titleId: watch.titleId,
							topicUrl: watch.topicUrl,
							kind: "reopened",
							message: null,
						});
					}
					continue;
				}
				const saved = await patch(watch, {
					watch: "completed",
					completedBy: "auto",
					lastChangedAt: deps.now(),
					lastError: null,
				});
				if (!saved) continue;
				result.completed += 1;
				await tryRecordEvent({
					titleId: watch.titleId,
					topicUrl: watch.topicUrl,
					kind: kindOf(watch) === "films" ? "downloaded" : "completed",
					message:
						kindOf(watch) === "tv" && watch.episodes
							? `${watch.episodes.have} из ${watch.episodes.total}`
							: null,
				});
			} catch (error) {
				logger.warn(
					{
						err: error instanceof Error ? error.message : String(error),
						watchId: listed.id,
					},
					"watchlist: failed to check whether a watch is complete",
				);
			}
		}
		return result;
	}

	return { run };
}

export type Completion = ReturnType<typeof createCompletion>;
