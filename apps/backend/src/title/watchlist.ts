import type { WatchlistSettings } from "../settings/watchlist-settings";
import { logger } from "../utils/logger";
import { normalizeWanted, type WantedRelease } from "./release-rules";
import { listEngineTorrentsSafe, toWatchView } from "./title";
import type {
	Title,
	TitleWaitDetails,
	TitleWatchView,
	TopicLiveTorrent,
	WatchlistItem,
	WatchlistOverview,
} from "./title.types";
import { extractTopicId, findTransferForTopic } from "./topic-tag";
import {
	NO_WATCH_DETAILS,
	type RecordWatchEventInput,
	type TitleWatchRecord,
} from "./watch/check-topic-now";
import { parseEpisodeProgress } from "./watch/episode-progress";
import { nextNightlyCheck, nextWaitingCheck } from "./watch/next-check";
import type { EngineTorrentSummary } from "./watch/sync-watches-from-engine";
import { seasonAfter, type TitleSchedule } from "./watch/title-schedule";
import type {
	TitleWatchEvent,
	WatchHistoryEvent,
} from "./watch/title-watch-event";

export type { WatchlistItem } from "./title.types";

export type WatchlistDeps = {
	/** `module.get({ id, language: "ru-RU" })`. */
	getTitle: (titleId: string) => Promise<Title>;
	loadWatchByTitleId: (titleId: string) => Promise<TitleWatchRecord | null>;
	loadWatchById: (id: string) => Promise<TitleWatchRecord | null>;
	listWatchlistRecords: () => Promise<TitleWatchRecord[]>;
	saveWatch: (r: TitleWatchRecord) => Promise<void>;
	deleteWatch: (id: string) => Promise<void>;
	listTopicTorrents: () => Promise<TopicLiveTorrent[]>;
	/** For episode progress (`parseEpisodeProgress`). */
	listEngineTorrents: () => Promise<EngineTorrentSummary[]>;
	/** `waitingSearch.checkOne`. */
	checkWaiting: (watchId: string) => Promise<TitleWatchRecord | null>;
	/** `module.checkTopic`: checks the row that watches this topic. */
	checkTracking: (target: {
		topicUrl: string;
		titleId: string;
	}) => Promise<unknown>;
	loadRules: () => Promise<WatchlistSettings>;
	/** When the last waiting search started; null when it never ran. */
	loadLastSearchStart: () => Promise<string | null>;
	/** Throws while TMDB is unreachable. */
	fetchSchedule: (titleId: string) => Promise<TitleSchedule>;
	/** Newest first, feed kinds only. */
	listRecentEvents: (limit: number) => Promise<TitleWatchEvent[]>;
	/** Newest first. */
	listHistory: (input: {
		titleId: string | null;
		topicUrl: string | null;
		limit: number;
	}) => Promise<WatchHistoryEvent[]>;
	recordEvent: (event: RecordWatchEventInput) => Promise<void>;
	/** Keeps a Transfer linked to its Title after the watch lets the Topic go. */
	linkTopic: (topicId: string, titleId: string) => Promise<void>;
	now: () => string;
	newId: () => string;
};

export class WatchlistError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "WatchlistError";
	}
}

type ListedRecord = TitleWatchRecord & { titleId: string };

type EngineSnapshot = {
	topic: TopicLiveTorrent[];
	torrents: EngineTorrentSummary[];
};

type Clock = {
	rules: WatchlistSettings;
	nextWaitingCheckAt: string;
	nextNightlyCheckAt: string;
};

const NEWS_LIMIT = 40;
const HISTORY_LIMIT = 50;

/** Legacy rows (made before «Жду») backfilled with TMDB name/poster/year per `list()` call. */
const BACKFILL_PER_LIST = 5;

function toItem(
	record: ListedRecord,
	engine: EngineSnapshot,
	clock: Clock,
): WatchlistItem {
	const topicId = record.topicUrl ? extractTopicId(record.topicUrl) : null;
	const transfer = topicId ? findTransferForTopic(topicId, engine.topic) : null;
	const hash = record.qbHash ?? transfer?.hash ?? null;
	const torrent = hash
		? engine.torrents.find((item) => item.hash === hash)
		: null;
	const isPackDownloaded = record.packDownloadedAt !== null;
	return {
		id: record.id,
		titleId: record.titleId,
		kind: record.kind,
		name: record.titleName,
		poster: record.poster,
		year: record.year,
		season: record.season,
		watch: record.watch,
		topicUrl: record.topicUrl,
		lastCheckedAt: record.lastCheckedAt,
		lastChangedAt: record.lastChangedAt,
		lastError: record.lastError,
		waitingOutcome: record.waitingOutcome,
		waitingOutcomeDetail: record.waitingOutcomeDetail,
		episodes:
			record.episodes ?? (torrent ? parseEpisodeProgress(torrent.name) : null),
		transfer,
		createdAt: record.createdAt,
		wanted: record.wanted,
		releaseTitle: record.releaseTitle,
		findings: record.findings,
		schedule: record.schedule,
		isPackDownloaded,
		nextSeason: isPackDownloaded
			? seasonAfter(record.schedule, record.season)
			: null,
		nextCheckAt:
			record.watch === "waiting"
				? clock.nextWaitingCheckAt
				: record.watch === "tracking"
					? clock.nextNightlyCheckAt
					: null,
		completedBy: record.completedBy,
		keepWatching: record.keepWatching,
	};
}

function isListed(record: TitleWatchRecord): record is ListedRecord {
	return record.titleId !== null && record.watch !== "off";
}

/** «Жду»: put a Title on the watchlist, list it, take it off, check it now. */
export function createWatchlist(deps: WatchlistDeps) {
	/** Engine state for transfers/episodes; empty when the engine is unreachable. */
	async function loadEngine(): Promise<EngineSnapshot> {
		const [topic, torrents] = await Promise.all([
			deps.listTopicTorrents().catch(() => []),
			listEngineTorrentsSafe(deps),
		]);
		return { topic, torrents };
	}

	async function loadClock(): Promise<Clock> {
		const [rules, lastStartedAt] = await Promise.all([
			deps.loadRules(),
			deps.loadLastSearchStart(),
		]);
		const now = new Date(deps.now());
		return {
			rules,
			nextWaitingCheckAt: nextWaitingCheck({
				lastStartedAt,
				intervalHours: rules.checkIntervalHours,
				now,
			}),
			nextNightlyCheckAt: nextNightlyCheck(now),
		};
	}

	async function itemOf(record: ListedRecord): Promise<WatchlistItem> {
		const [engine, clock] = await Promise.all([loadEngine(), loadClock()]);
		return toItem(record, engine, clock);
	}

	async function tryRecordEvent(
		record: TitleWatchRecord,
		kind: RecordWatchEventInput["kind"],
		message: string | null = null,
	): Promise<void> {
		try {
			await deps.recordEvent({
				titleId: record.titleId,
				topicUrl: record.topicUrl,
				kind,
				message,
			});
		} catch (error) {
			logger.warn(
				{ err: error instanceof Error ? error.message : String(error), kind },
				"watchlist: failed to record watch event",
			);
		}
	}

	async function loadListed(id: string): Promise<ListedRecord | null> {
		const record = await deps.loadWatchById(id);
		return record && isListed(record) ? record : null;
	}

	async function saveAndShow(
		record: ListedRecord,
		kind: RecordWatchEventInput["kind"],
		message: string | null = null,
	): Promise<WatchlistItem> {
		await deps.saveWatch(record);
		await tryRecordEvent(record, kind, message);
		return itemOf(record);
	}

	/**
	 * Sends a watch back to waiting for another release. The one it had is
	 * remembered, so the search does not hand the same thing over again; its
	 * files and Transfer are left alone.
	 */
	async function waitAgain<T extends TitleWatchRecord>(
		record: T,
		changes: { wanted?: WantedRelease | null; season?: number },
	): Promise<T> {
		const topicId = record.topicUrl ? extractTopicId(record.topicUrl) : null;
		if (topicId && record.titleId) {
			await deps.linkTopic(topicId, record.titleId);
		}
		return {
			...record,
			watch: "waiting",
			source: "manual",
			topicUrl: null,
			qbHash: null,
			size: null,
			registeredAt: null,
			contentHash: null,
			lastCheckedAt: null,
			lastChangedAt: deps.now(),
			lastError: null,
			waitingOutcome: null,
			waitingOutcomeDetail: null,
			...NO_WATCH_DETAILS,
			schedule: record.schedule,
			wanted: record.wanted,
			ignoredTopics: record.topicUrl
				? [...new Set([...record.ignoredTopics, record.topicUrl])]
				: record.ignoredTopics,
			...changes,
		};
	}

	async function viewOf(record: TitleWatchRecord): Promise<TitleWatchView> {
		return toWatchView(record, await listEngineTorrentsSafe(deps));
	}

	/** Puts a switched-off watch back: a series with its topic resumes tracking. */
	function revive(off: TitleWatchRecord, title: Title): TitleWatchRecord {
		const fromMeta = {
			titleName: title.meta.name ?? off.titleName,
			poster: title.meta.poster ?? off.poster,
			year: title.meta.year ?? off.year,
			lastChangedAt: deps.now(),
			lastError: null,
			completedBy: null,
		};
		if (title.facet === "tv" && off.topicUrl) {
			return { ...off, ...fromMeta, kind: "tv", watch: "tracking" };
		}
		return {
			...off,
			...fromMeta,
			...searchFields(title),
			watch: "waiting",
			source: "manual",
			topicUrl: null,
			qbHash: null,
			size: null,
			registeredAt: null,
			contentHash: null,
			lastCheckedAt: null,
			waitingOutcome: null,
			waitingOutcomeDetail: null,
		};
	}

	function searchFields(title: Title) {
		return {
			kind: title.facet,
			season: title.facet === "tv" ? title.meta.seasons : null,
		};
	}

	function newWaiting(titleId: string, title: Title): TitleWatchRecord {
		const now = deps.now();
		return {
			id: deps.newId(),
			topicUrl: null,
			titleId,
			...searchFields(title),
			watch: "waiting",
			source: "manual",
			titleName: title.meta.name,
			poster: title.meta.poster,
			year: title.meta.year,
			size: null,
			registeredAt: null,
			contentHash: null,
			qbHash: null,
			lastCheckedAt: null,
			lastChangedAt: now,
			lastError: null,
			waitingOutcome: null,
			waitingOutcomeDetail: null,
			...NO_WATCH_DETAILS,
			createdAt: now,
		};
	}

	/**
	 * Best-effort: the first few nameless TMDB rows get their name/poster/year
	 * from TMDB (`ru-RU`). Any failure leaves the row as it was.
	 */
	async function backfillNames<T extends ListedRecord>(
		records: T[],
	): Promise<T[]> {
		const nameless = records
			.filter(
				(record) =>
					record.titleName === null && record.titleId.startsWith("tmdb:"),
			)
			.slice(0, BACKFILL_PER_LIST);
		if (nameless.length === 0) return records;

		const filled = new Map<string, T>();
		await Promise.all(
			nameless.map(async (record) => {
				try {
					const title = await deps.getTitle(record.titleId);
					const name = title.meta.name?.trim();
					if (title.metaStatus !== "ok" || !name) return;
					// Patch the current row, not the listed snapshot, so a state
					// change made meanwhile (e.g. by the waiting search) is kept.
					const current = await deps.loadWatchById(record.id);
					if (!current) return;
					// `getTitle` may already have filled it (title.get backfills the Title's row).
					const info =
						current.titleName !== null
							? {
									titleName: current.titleName,
									poster: current.poster,
									year: current.year,
								}
							: {
									titleName: name,
									poster: current.poster ?? title.meta.poster,
									year: current.year ?? title.meta.year,
								};
					if (current.titleName === null) {
						await deps.saveWatch({ ...current, ...info });
					}
					filled.set(record.id, { ...record, ...info });
				} catch (error) {
					logger.warn(
						{
							err: error instanceof Error ? error.message : String(error),
							titleId: record.titleId,
						},
						"watchlist: failed to backfill title name",
					);
				}
			}),
		);
		return records.map((record) => filled.get(record.id) ?? record);
	}

	/** The existing watch of a Title someone presses «Жду» on (maybe with own rules). */
	async function waitOnExisting(
		existing: TitleWatchRecord,
		wanted: WantedRelease | null | undefined,
	): Promise<TitleWatchRecord> {
		// Without rules of their own nothing changes: the Title is watched already.
		if (wanted === undefined) return existing;
		if (existing.watch === "waiting") {
			const updated = { ...existing, ...newRules(wanted) };
			await deps.saveWatch(updated);
			await tryRecordEvent(updated, "wanted-changed");
			return updated;
		}
		if (existing.kind === "films" && wanted) {
			const updated = await waitAgain(existing, { wanted });
			await deps.saveWatch(updated);
			await tryRecordEvent(updated, "waiting-started");
			return updated;
		}
		return existing;
	}

	/** New rules make the last answer about the old ones meaningless. */
	function newRules(wanted: WantedRelease | null) {
		return {
			wanted,
			waitingOutcome: null,
			waitingOutcomeDetail: null,
			findings: null,
			lastError: null,
		};
	}

	return {
		/**
		 * A Title that already has a watch keeps it (no second row); a
		 * switched-off one is re-used; otherwise a new waiting row is created.
		 * `wanted` describes the release to wait for: a film that is already
		 * downloading or downloaded then waits again, for that release.
		 */
		async wait(input: {
			titleId: string;
			wanted?: WantedRelease | null;
		}): Promise<TitleWatchView> {
			const wanted =
				input.wanted === undefined ? undefined : normalizeWanted(input.wanted);
			const existing = await deps.loadWatchByTitleId(input.titleId);
			if (existing && existing.watch !== "off") {
				return viewOf(await waitOnExisting(existing, wanted));
			}

			const title = await deps.getTitle(input.titleId);
			if (!title.facet) {
				throw new WatchlistError("Ждать можно только фильм или сериал из TMDB");
			}
			// Without TMDB data the row would have no name, season or search queries.
			if (title.metaStatus !== "ok") {
				throw new WatchlistError("TMDB недоступен — попробуйте позже");
			}

			const schedule = await deps
				.fetchSchedule(input.titleId)
				.catch(() => existing?.schedule ?? null);
			const record: TitleWatchRecord = {
				...(existing
					? revive(existing, title)
					: newWaiting(input.titleId, title)),
				schedule,
				wanted: wanted === undefined ? (existing?.wanted ?? null) : wanted,
			};
			await deps.saveWatch(record);
			await tryRecordEvent(
				record,
				record.watch === "waiting" ? "waiting-started" : "resumed",
			);
			return viewOf(record);
		},

		/** Changes what a waiting watch waits for; `null` = the general rules. */
		async setWanted(input: {
			id: string;
			wanted: WantedRelease | null;
		}): Promise<WatchlistItem | null> {
			const record = await loadListed(input.id);
			if (!record) return null;
			if (record.watch !== "waiting") {
				throw new WatchlistError(
					"Правила можно менять, только пока релиз не найден",
				);
			}
			return saveAndShow(
				{ ...record, ...newRules(normalizeWanted(input.wanted)) },
				"wanted-changed",
			);
		},

		/**
		 * Brings a completed watch back. A film waits for another release, so it
		 * needs own rules: by the general ones the search would just download the
		 * same film again. A series is followed again and stays so.
		 */
		async restore(input: {
			id: string;
			wanted?: WantedRelease | null;
		}): Promise<WatchlistItem | null> {
			const record = await loadListed(input.id);
			if (!record) return null;
			if (record.watch !== "completed") {
				throw new WatchlistError("Вернуть можно только завершённое");
			}
			if (record.kind === "tv" && record.topicUrl) {
				return saveAndShow(
					{
						...record,
						watch: "tracking",
						completedBy: null,
						keepWatching: true,
						lastChangedAt: deps.now(),
					},
					"restored",
				);
			}
			const wanted = normalizeWanted(input.wanted ?? null);
			if (record.kind === "films" && !wanted) {
				throw new WatchlistError("Укажите, какой релиз фильма ждать");
			}
			return saveAndShow(await waitAgain(record, { wanted }), "restored");
		},

		/** The person is done with it, whatever TMDB and the engine say. */
		async finish(input: { id: string }): Promise<WatchlistItem | null> {
			const record = await loadListed(input.id);
			if (!record) return null;
			if (record.watch === "waiting") {
				throw new WatchlistError("Релиз ещё не найден — завершать нечего");
			}
			if (record.watch === "completed") return itemOf(record);
			return saveAndShow(
				{
					...record,
					watch: "completed",
					completedBy: "user",
					keepWatching: false,
					lastChangedAt: deps.now(),
					lastError: null,
				},
				"finished",
			);
		},

		/** The season on disk is whole: wait for the next one TMDB lists. */
		async waitNextSeason(input: { id: string }): Promise<WatchlistItem | null> {
			const record = await loadListed(input.id);
			if (!record) return null;
			const season =
				record.packDownloadedAt !== null
					? seasonAfter(record.schedule, record.season)
					: null;
			if (record.kind !== "tv" || season === null) {
				throw new WatchlistError("Следующего сезона пока нет");
			}
			return saveAndShow(
				await waitAgain(record, { season }),
				"next-season",
				String(season),
			);
		},

		/**
		 * Waits for a given season, whatever the Title's watch was about before. `null` when
		 * there is nothing to change: it waits already, or follows this season or a later one.
		 */
		async waitSeason(input: {
			titleId: string;
			season: number;
		}): Promise<TitleWatchRecord | null> {
			const { titleId, season } = input;
			const existing = await deps.loadWatchByTitleId(titleId);
			if (existing) {
				const isBusy =
					existing.watch === "waiting" || existing.watch === "downloading";
				const isFollowed =
					existing.watch === "tracking" || existing.watch === "paused";
				if (
					isBusy ||
					(isFollowed &&
						(existing.season === null || existing.season >= season))
				) {
					return null;
				}
				const record = await waitAgain(existing, { season });
				await deps.saveWatch(record);
				await tryRecordEvent(record, "next-season", String(season));
				return record;
			}

			const title = await deps.getTitle(titleId);
			if (title.facet !== "tv" || title.metaStatus !== "ok") {
				throw new WatchlistError("TMDB недоступен — попробуйте позже");
			}
			const record: TitleWatchRecord = {
				...newWaiting(titleId, title),
				season,
				schedule: await deps.fetchSchedule(titleId).catch(() => null),
			};
			await deps.saveWatch(record);
			await tryRecordEvent(record, "next-season", String(season));
			return record;
		},

		async history(input: { id: string }): Promise<WatchHistoryEvent[]> {
			const record = await deps.loadWatchById(input.id);
			if (!record) return [];
			return deps.listHistory({
				titleId: record.titleId,
				topicUrl: record.topicUrl,
				limit: HISTORY_LIMIT,
			});
		},

		/** The Title's own watch with everything its page explains. */
		async details(input: { titleId: string }): Promise<TitleWaitDetails> {
			const record = await deps.loadWatchByTitleId(input.titleId);
			const [engine, clock] = await Promise.all([loadEngine(), loadClock()]);
			return {
				item: record && isListed(record) ? toItem(record, engine, clock) : null,
				rules: clock.rules,
			};
		},

		async overview(): Promise<WatchlistOverview> {
			const [items, clock, events] = await Promise.all([
				this.list(),
				loadClock(),
				deps.listRecentEvents(NEWS_LIMIT).catch(() => []),
			]);
			const byTitle = new Map(items.map((item) => [item.titleId, item]));
			return {
				...clock,
				items,
				news: events.flatMap((event) => {
					const item = event.titleId ? byTitle.get(event.titleId) : undefined;
					return item
						? [
								{
									...event,
									titleId: item.titleId,
									name: item.name,
									poster: item.poster,
								},
							]
						: [];
				}),
			};
		},

		/** A series watch with a topic is switched off (the engine sync would recreate it); anything else is deleted. */
		async remove(input: { id: string }): Promise<void> {
			const record = await deps.loadWatchById(input.id);
			if (!record) return;
			if (record.kind === "tv" && record.topicUrl) {
				await deps.saveWatch({
					...record,
					watch: "off",
					lastChangedAt: deps.now(),
				});
				return;
			}
			await deps.deleteWatch(record.id);
		},

		async list(): Promise<WatchlistItem[]> {
			const [records, engine, clock] = await Promise.all([
				deps.listWatchlistRecords(),
				loadEngine(),
				loadClock(),
			]);
			const listed = await backfillNames(records.filter(isListed));
			return listed.map((record) => toItem(record, engine, clock));
		},

		/** Pause/resume this row (not "the Title's watch": a Title may have several rows). */
		async setState(input: {
			id: string;
			watch: "tracking" | "paused";
		}): Promise<WatchlistItem | null> {
			const record = await deps.loadWatchById(input.id);
			if (!record || !isListed(record)) return null;
			if (
				(record.watch !== "tracking" && record.watch !== "paused") ||
				!record.topicUrl
			) {
				throw new WatchlistError(
					"Приостановить можно только отслеживаемый сериал",
				);
			}
			const updated: ListedRecord = {
				...record,
				watch: input.watch,
			};
			if (record.watch !== input.watch) {
				await deps.saveWatch(updated);
				await tryRecordEvent(
					updated,
					input.watch === "paused" ? "paused" : "resumed",
				);
			}
			return itemOf(updated);
		},

		async checkNow(input: { id: string }): Promise<WatchlistItem | null> {
			const record = await deps.loadWatchById(input.id);
			if (!record) return null;

			if (record.watch === "waiting") {
				await deps.checkWaiting(record.id);
			} else if (
				(record.watch === "tracking" || record.watch === "paused") &&
				record.titleId &&
				record.topicUrl
			) {
				// By this row's own topic: a Title may have several rows.
				await deps.checkTracking({
					topicUrl: record.topicUrl,
					titleId: record.titleId,
				});
			}

			// A waiting row may have been merged into the row that owns its topic.
			const current =
				(await deps.loadWatchById(record.id)) ??
				(record.titleId ? await deps.loadWatchByTitleId(record.titleId) : null);
			if (!current || !isListed(current)) return null;
			return itemOf(current);
		},
	};
}

export type Watchlist = ReturnType<typeof createWatchlist>;
