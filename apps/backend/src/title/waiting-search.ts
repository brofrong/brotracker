import type { WatchlistSettings } from "../settings/watchlist-settings";
import { logger } from "../utils/logger";
import { explainReleases, pickRelease, type PickTarget } from "./release-pick";
import { effectiveRules } from "./release-rules";
import type {
	TitleKind,
	TitleTorrentCandidate,
	TopicLiveTorrent,
} from "./title.types";
import { extractTopicId, findTransferForTopic } from "./topic-tag";
import type {
	RecordWatchEventInput,
	TitleWatchRecord,
	WaitingOutcome,
} from "./watch/check-topic-now";

export type WaitingTarget = PickTarget & { queries: string[] };

export type WaitingSearchDeps = {
	listWaiting: () => Promise<TitleWatchRecord[]>;
	listDownloading: () => Promise<TitleWatchRecord[]>;
	loadWatchById: (id: string) => Promise<TitleWatchRecord | null>;
	loadWatchByTopicUrl: (topicUrl: string) => Promise<TitleWatchRecord | null>;
	saveWatch: (r: TitleWatchRecord) => Promise<void>;
	deleteWatch: (id: string) => Promise<void>;
	loadTarget: (watch: TitleWatchRecord) => Promise<WaitingTarget | null>;
	/** Throws when trackers are unavailable. */
	searchTracker: (query: string) => Promise<TitleTorrentCandidate[]>;
	loadRules: () => Promise<WatchlistSettings>;
	addToEngine: (
		torrentFileUrl: string,
		kind: TitleKind,
		topicId: string | null,
	) => Promise<void>;
	listTopicTorrents: () => Promise<TopicLiveTorrent[]>;
	recordEvent: (e: RecordWatchEventInput) => Promise<void>;
	now: () => string;
};

export type WaitingSearchRun = {
	checked: number;
	started: number;
	failed: number;
};

/** What happened to one waiting watch; drives run counters and log lines. */
type CheckOutcome =
	| { kind: "started"; record: TitleWatchRecord }
	| { kind: "merged"; record: TitleWatchRecord }
	| { kind: "waiting"; record: TitleWatchRecord }
	| { kind: "failed"; record: TitleWatchRecord }
	/** The release's topic is already watched for another Title; still waiting. */
	| { kind: "conflict"; record: TitleWatchRecord }
	/** The row was removed or left `waiting` while we were working on it. */
	| { kind: "skipped"; record: null };

/** What the trackers returned; judged later, by the rules of the re-read row. */
type SearchResult =
	| {
			type: "found";
			candidates: TitleTorrentCandidate[];
			target: WaitingTarget;
	  }
	| { type: "error"; message: string };

const SKIPPED: CheckOutcome = { kind: "skipped", record: null };

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function describeWatch(watch: TitleWatchRecord): string {
	return watch.titleName ?? watch.titleId ?? watch.id;
}

function describeOutcome(outcome: CheckOutcome): string {
	switch (outcome.kind) {
		case "started":
			return `started (${outcome.record.watch})`;
		case "merged":
			return "merged into existing watch";
		case "skipped":
			return "skipped (no longer waiting)";
		case "conflict":
			return `still waiting: ${outcome.record.lastError}`;
		case "waiting":
		case "failed": {
			const { waitingOutcome, waitingOutcomeDetail, lastError } =
				outcome.record;
			const reason = lastError ?? waitingOutcomeDetail;
			const label = waitingOutcome ?? "add-failed";
			return reason ? `${label}: ${reason}` : label;
		}
	}
}

/**
 * «Жду»: searches trackers for each waiting watch, starts the first release
 * that passes the watchlist rules, and marks downloaded films completed.
 */
export function createWaitingSearch(deps: WaitingSearchDeps) {
	async function tryRecordEvent(event: RecordWatchEventInput): Promise<void> {
		try {
			await deps.recordEvent(event);
		} catch (error) {
			// best-effort; feed recording must not break the search flow
			logger.warn(
				{ err: errorMessage(error), kind: event.kind, titleId: event.titleId },
				"watchlist: failed to record watch event",
			);
		}
	}

	/**
	 * One history line per change of the answer, not one per check: a year of
	 * "nothing yet" would bury everything else.
	 */
	async function recordSearchResult(
		before: TitleWatchRecord,
		after: { outcome: WaitingOutcome; detail: string | null },
	): Promise<void> {
		if (
			before.waitingOutcome === after.outcome &&
			before.waitingOutcomeDetail === after.detail
		) {
			return;
		}
		await tryRecordEvent({
			titleId: before.titleId,
			topicUrl: null,
			kind: "search-result",
			message: after.detail
				? `${after.outcome}:${after.detail}`
				: after.outcome,
		});
	}

	/**
	 * Re-reads the row so a stale snapshot is never saved back over a watch the
	 * user removed or another run already started (`saveWatch` upserts by id).
	 */
	async function reloadWaiting(id: string): Promise<TitleWatchRecord | null> {
		const current = await deps.loadWatchById(id);
		return current && current.watch === "waiting" ? current : null;
	}

	async function searchAll(
		queries: string[],
	): Promise<TitleTorrentCandidate[]> {
		const byTorrentId = new Map<string, TitleTorrentCandidate>();
		for (const query of queries) {
			for (const found of await deps.searchTracker(query)) {
				if (!byTorrentId.has(found.torrentId)) {
					byTorrentId.set(found.torrentId, found);
				}
			}
		}
		return [...byTorrentId.values()];
	}

	async function markFailed(
		watch: TitleWatchRecord,
		message: string,
		checkedAt: string,
	): Promise<CheckOutcome> {
		const record: TitleWatchRecord = {
			...watch,
			waitingOutcome: "search-failed",
			waitingOutcomeDetail: null,
			lastCheckedAt: checkedAt,
			lastError: message,
		};
		await deps.saveWatch(record);
		await recordSearchResult(watch, { outcome: "search-failed", detail: null });
		return { kind: "failed", record };
	}

	/**
	 * The topic is already watched by another row: hand it the Title and drop
	 * this one — unless that row belongs to another Title (mirrors
	 * `attachTopicToWaiting`): then neither row is touched beyond noting why
	 * this one keeps waiting.
	 */
	async function mergeIntoOwner(
		watch: TitleWatchRecord,
		owner: TitleWatchRecord,
		checkedAt: string,
	): Promise<CheckOutcome> {
		if (owner.titleId !== null && owner.titleId !== watch.titleId) {
			const conflict: TitleWatchRecord = {
				...watch,
				waitingOutcome: null,
				waitingOutcomeDetail: null,
				lastCheckedAt: checkedAt,
				lastError: `Найденная раздача уже отслеживается для другого тайтла (${owner.titleName ?? owner.titleId})`,
			};
			await deps.saveWatch(conflict);
			return { kind: "conflict", record: conflict };
		}
		const record: TitleWatchRecord = {
			...owner,
			titleId: watch.titleId,
			kind: watch.kind,
			titleName: watch.titleName,
			poster: watch.poster,
			year: watch.year,
			// A switched-off row would swallow the wait without a trace.
			watch:
				owner.watch === "off"
					? watch.kind === "films"
						? "downloading"
						: "tracking"
					: owner.watch,
			wanted: watch.wanted,
			ignoredTopics: watch.ignoredTopics,
			schedule: watch.schedule ?? owner.schedule,
		};
		await deps.saveWatch(record);
		await deps.deleteWatch(watch.id);
		return { kind: "merged", record };
	}

	async function startDownload(
		watch: TitleWatchRecord,
		release: TitleTorrentCandidate,
		kind: TitleKind,
		checkedAt: string,
	): Promise<CheckOutcome> {
		const owner = await deps.loadWatchByTopicUrl(release.topicUrl);
		if (owner && owner.id !== watch.id) {
			return mergeIntoOwner(watch, owner, checkedAt);
		}

		try {
			const topicId = extractTopicId(release.topicUrl);
			if (!topicId) {
				throw new Error("Некорректный topic URL");
			}
			// A previous run may have added it and then failed to save the row.
			const existing = findTransferForTopic(
				topicId,
				await deps.listTopicTorrents(),
			);
			if (!existing) {
				await deps.addToEngine(release.torrentFileUrl, kind, topicId);
			}
		} catch (error) {
			const message = errorMessage(error);
			const record: TitleWatchRecord = {
				...watch,
				waitingOutcome: null,
				waitingOutcomeDetail: null,
				lastCheckedAt: checkedAt,
				lastError: message,
			};
			await deps.saveWatch(record);
			// One event per distinct error, not one per interval while the engine is down.
			if (message !== watch.lastError) {
				await tryRecordEvent({
					titleId: watch.titleId,
					topicUrl: release.topicUrl,
					kind: "add-failed",
					message,
				});
			}
			return { kind: "failed", record };
		}

		const record: TitleWatchRecord = {
			...watch,
			kind,
			topicUrl: release.topicUrl,
			watch: kind === "films" ? "downloading" : "tracking",
			source: "manual",
			size: release.size,
			qbHash: null,
			lastCheckedAt: checkedAt,
			lastChangedAt: checkedAt,
			lastError: null,
			waitingOutcome: null,
			waitingOutcomeDetail: null,
			releaseTitle: release.title,
			findings: null,
			episodes: null,
			packDownloadedAt: null,
		};
		await deps.saveWatch(record);
		await tryRecordEvent({
			titleId: watch.titleId,
			topicUrl: release.topicUrl,
			kind: "download-started",
			message: release.title,
			newSize: release.size,
		});
		return { kind: "started", record };
	}

	async function search(watch: TitleWatchRecord): Promise<SearchResult> {
		const target = await deps.loadTarget(watch);
		if (!target) {
			return { type: "error", message: "Нет данных о тайтле для поиска" };
		}
		try {
			return {
				type: "found",
				candidates: await searchAll(target.queries),
				target,
			};
		} catch (error) {
			return { type: "error", message: errorMessage(error) };
		}
	}

	async function check(
		watch: TitleWatchRecord,
		settings: WatchlistSettings,
	): Promise<CheckOutcome> {
		const checkedAt = deps.now();
		const result = await search(watch);

		// Searching can take a while: judge by the current row only — it may be
		// gone, wait for another season, or have new rules.
		const current = await reloadWaiting(watch.id);
		if (!current || current.season !== watch.season) return SKIPPED;

		if (result.type === "error") {
			return markFailed(current, result.message, checkedAt);
		}
		const { candidates, target } = result;
		const rules = effectiveRules(
			settings,
			current.wanted,
			current.ignoredTopics,
		);
		const pick = pickRelease(candidates, target, rules);
		if (pick.status === "found") {
			return startDownload(current, pick.candidate, target.kind, checkedAt);
		}

		const record: TitleWatchRecord = {
			...current,
			waitingOutcome: pick.outcome,
			waitingOutcomeDetail: pick.detail,
			lastCheckedAt: checkedAt,
			lastError: null,
			findings: explainReleases(candidates, target, rules, checkedAt),
		};
		await deps.saveWatch(record);
		await recordSearchResult(current, pick);
		return { kind: "waiting", record };
	}

	return {
		async runAll(log?: (line: string) => void): Promise<WaitingSearchRun> {
			const run: WaitingSearchRun = { checked: 0, started: 0, failed: 0 };
			const waiting = await deps.listWaiting();
			if (waiting.length === 0) return run;
			const rules = await deps.loadRules();

			for (const listed of waiting) {
				const name = describeWatch(listed);
				let outcome: CheckOutcome;
				try {
					// `listed` may be stale: the user could have removed it, or
					// `checkOne` already started it, since `listWaiting` ran.
					const watch = await reloadWaiting(listed.id);
					outcome = watch ? await check(watch, rules) : SKIPPED;
				} catch (error) {
					const message = errorMessage(error);
					run.checked += 1;
					run.failed += 1;
					log?.(`${name}: error: ${message}`);
					// Leave a trace on the row, like a failed search.
					try {
						const current = await reloadWaiting(listed.id);
						if (current) await markFailed(current, message, deps.now());
					} catch (markError) {
						logger.warn(
							{ err: errorMessage(markError), watchId: listed.id },
							"watchlist: failed to mark a failed check",
						);
					}
					continue;
				}
				if (outcome.kind !== "skipped") run.checked += 1;
				if (outcome.kind === "started") run.started += 1;
				if (outcome.kind === "failed") run.failed += 1;
				log?.(`${name}: ${describeOutcome(outcome)}`);
			}
			return run;
		},

		async checkOne(watchId: string): Promise<TitleWatchRecord | null> {
			const watch = await deps.loadWatchById(watchId);
			if (!watch || watch.watch !== "waiting") return null;
			const rules = await deps.loadRules();
			const outcome = await check(watch, rules);
			return outcome.record;
		},

		async syncDownloads(): Promise<{ completed: number }> {
			const films = (await deps.listDownloading()).filter(
				(watch) => watch.kind === "films" && watch.topicUrl !== null,
			);
			if (films.length === 0) return { completed: 0 };

			const torrents = await deps.listTopicTorrents();
			let completed = 0;
			for (const watch of films) {
				const topicUrl = watch.topicUrl;
				const topicId = topicUrl ? extractTopicId(topicUrl) : null;
				if (!topicId) continue;
				const transfer = findTransferForTopic(topicId, torrents);
				if (!transfer || transfer.progress < 1) continue;

				await deps.saveWatch({
					...watch,
					watch: "completed",
					completedBy: "auto",
					lastChangedAt: deps.now(),
				});
				await tryRecordEvent({
					titleId: watch.titleId,
					topicUrl,
					kind: "downloaded",
					message: null,
				});
				completed += 1;
			}
			return { completed };
		},
	};
}
