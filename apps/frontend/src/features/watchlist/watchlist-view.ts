import type { AppRouter } from "@brotracker/backend/appRouter";
import type { inferRouterOutputs } from "@trpc/server";

import type { Translate } from "#/shared/i18n/translate";
import { formatBytes } from "#/shared/lib/format";
import {
	daysUntil,
	formatDay,
	formatRelativeTime,
} from "#/shared/lib/relative-time";

type TitleOutputs = inferRouterOutputs<AppRouter>["title"];

export type WatchlistOverview = TitleOutputs["watchlistOverview"];
export type WatchlistItem = WatchlistOverview["items"][number];
export type WatchHistoryEvent = TitleOutputs["watchlistHistory"][number];

export type WaitingOutcome = NonNullable<WatchlistItem["waitingOutcome"]>;

export type WatchlistStage =
	"waiting" | "downloading" | "tracking" | "completed";

/** Groups of the main list; what is completed has a section of its own. */
export const ACTIVE_STAGES = ["downloading", "waiting", "tracking"] as const;
export type ActiveStage = (typeof ACTIVE_STAGES)[number];

type StageInput = Pick<WatchlistItem, "watch" | "transfer">;

export function stageOf(item: StageInput): WatchlistStage {
	switch (item.watch) {
		case "waiting":
			return "waiting";
		case "downloading":
			return "downloading";
		case "completed":
			return "completed";
		default:
			// tracking | paused (an "off" row never reaches the watchlist).
			return item.transfer != null && item.transfer.progress < 1
				? "downloading"
				: "tracking";
	}
}

export function groupByStage<T extends StageInput>(
	items: T[],
): Record<WatchlistStage, T[]> {
	const groups: Record<WatchlistStage, T[]> = {
		waiting: [],
		downloading: [],
		tracking: [],
		completed: [],
	};
	for (const item of items) {
		groups[stageOf(item)].push(item);
	}
	return groups;
}

/**
 * The page polls while anything is downloading. A downloading film whose
 * torrent is gone from the engine has no transfer to watch, so it doesn't keep polling.
 */
export function hasActiveDownload(items: StageInput[]): boolean {
	return items.some(
		(item) => stageOf(item) === "downloading" && item.transfer != null,
	);
}

export type WaitingStatus =
	| { kind: "outcome"; outcome: WaitingOutcome; detail: string | null }
	| { kind: "error"; message: string }
	| { kind: "unchecked" };

/** Status line of a waiting row; a failed add clears the outcome, so the error shows instead. */
export function waitingStatus(
	item: Pick<
		WatchlistItem,
		"waitingOutcome" | "waitingOutcomeDetail" | "lastError"
	>,
): WaitingStatus {
	if (item.waitingOutcome != null) {
		return {
			kind: "outcome",
			outcome: item.waitingOutcome,
			detail: item.waitingOutcomeDetail,
		};
	}
	if (item.lastError) {
		return { kind: "error", message: item.lastError };
	}
	return { kind: "unchecked" };
}

export type WaitingStatusDisplay = {
	text: string;
	variant: "neutral" | "warning" | "error";
};

/** Copy + StatusDot variant for a waiting row; keys live in the `watchlist` namespace. */
export function waitingStatusDisplay(
	status: WaitingStatus,
	t: Translate,
): WaitingStatusDisplay {
	if (status.kind === "error") {
		return { text: status.message, variant: "error" };
	}
	if (status.kind === "unchecked") {
		return { text: t("notChecked"), variant: "neutral" };
	}
	const variant = status.outcome === "search-failed" ? "error" : "warning";
	if (status.outcome === "below-resolution" && status.detail == null) {
		// No release had a parsed resolution — naming one would be false.
		return { text: t("outcome.belowResolutionUnknown"), variant };
	}
	return {
		text: t(`outcome.${status.outcome}`, { best: status.detail }),
		variant,
	};
}

export type UpcomingEntry = {
	item: WatchlistItem;
	/** YYYY-MM-DD */
	date: string;
	what:
		| { kind: "digital" }
		| { kind: "premiere" }
		| { kind: "episode"; season: number; episode: number };
};

/** The next dated thing about a watch that is still going on; null when TMDB has no date ahead. */
export function upcomingOf(
	item: WatchlistItem,
	now: Date,
): UpcomingEntry | null {
	const { schedule } = item;
	if (!schedule || item.watch === "completed") return null;
	const isAhead = (date: string | null): date is string =>
		date !== null && daysUntil(date, now) >= 0;

	if (item.kind === "tv") {
		const next = schedule.nextEpisode;
		return next && isAhead(next.airDate)
			? {
					item,
					date: next.airDate,
					what: {
						kind: "episode",
						season: next.season,
						episode: next.episode,
					},
				}
			: null;
	}
	// A film already found has nothing ahead worth waiting for.
	if (item.watch !== "waiting") return null;
	const entries = [
		isAhead(schedule.releaseDate)
			? {
					item,
					date: schedule.releaseDate,
					what: { kind: "premiere" as const },
				}
			: null,
		isAhead(schedule.digitalDate)
			? {
					item,
					date: schedule.digitalDate,
					what: { kind: "digital" as const },
				}
			: null,
	].filter((entry) => entry !== null);
	entries.sort((a, b) => a.date.localeCompare(b.date));
	return entries[0] ?? null;
}

export function upcomingEntries(
	items: WatchlistItem[],
	now: Date,
): UpcomingEntry[] {
	return items
		.map((item) => upcomingOf(item, now))
		.filter((entry) => entry !== null)
		.sort((a, b) => a.date.localeCompare(b.date));
}

export type AttentionReason =
	| "trackers-down"
	| "add-failed"
	| "check-failed"
	| "rules-too-strict"
	| "nothing-found"
	| "transfer-missing"
	| "transfer-error"
	| "no-seeds";

/** A home release this old with nothing suitable means the rules are the problem. */
const STRICT_AFTER_DAYS = 14;
/** Without a home release date: the usual gap after the premiere, with a margin. */
const PREMIERE_GAP_DAYS = 120;

function isOutForLong(item: WatchlistItem, now: Date): boolean {
	const { schedule } = item;
	if (!schedule) return false;
	if (item.kind === "tv") {
		const season = schedule.seasons.find(
			({ number }) => number === item.season,
		);
		return (
			season?.airDate != null &&
			daysUntil(season.airDate, now) <= -STRICT_AFTER_DAYS
		);
	}
	if (schedule.digitalDate) {
		return daysUntil(schedule.digitalDate, now) <= -STRICT_AFTER_DAYS;
	}
	return (
		schedule.releaseDate !== null &&
		daysUntil(schedule.releaseDate, now) <= -PREMIERE_GAP_DAYS
	);
}

/**
 * Why a watch will not move on by itself; null while everything goes as it
 * should. `isEngineKnown` is false when no Transfer at all is visible: then the
 * engine is down and "the torrent is gone" would be a lie.
 */
export function attentionOf(
	item: WatchlistItem,
	now: Date,
	isEngineKnown: boolean,
): AttentionReason | null {
	switch (item.watch) {
		case "waiting":
			if (item.waitingOutcome === "search-failed") return "trackers-down";
			if (item.lastError) return "add-failed";
			if (!item.waitingOutcome || !isOutForLong(item, now)) return null;
			return item.waitingOutcome === "no-releases"
				? "nothing-found"
				: "rules-too-strict";
		case "downloading":
		case "tracking":
			if (item.lastError) return "check-failed";
			if (!item.transfer) {
				return isEngineKnown && !item.isPackDownloaded
					? "transfer-missing"
					: null;
			}
			if (item.transfer.stateKind === "error") return "transfer-error";
			return item.transfer.stateKind === "stalled" && item.transfer.progress < 1
				? "no-seeds"
				: null;
		default:
			return null;
	}
}

export function attentionEntries(
	items: WatchlistItem[],
	now: Date,
): Array<{ item: WatchlistItem; reason: AttentionReason }> {
	const isEngineKnown = items.some((item) => item.transfer !== null);
	return items.flatMap((item) => {
		const reason = attentionOf(item, now, isEngineKnown);
		return reason ? [{ item, reason }] : [];
	});
}

type NewsEvent = WatchlistOverview["news"][number];

/** News are good news: failures are shown as stuck instead. */
const NEWS_KINDS: ReadonlySet<string> = new Set([
	"torrent-updated",
	"progress-changed",
	"completed",
	"download-started",
	"downloaded",
]);
const NEWS_DAYS = 30;

/** Recent finds, the latest per Title: "found" and "downloaded" of one film are one story. */
export function recentFinds(
	news: NewsEvent[],
	now: Date,
	limit: number,
): NewsEvent[] {
	const since = now.getTime() - NEWS_DAYS * 86_400_000;
	const seen = new Set<string>();
	return news
		.filter((event) => {
			if (
				!NEWS_KINDS.has(event.kind) ||
				new Date(event.createdAt).getTime() < since ||
				seen.has(event.titleId)
			) {
				return false;
			}
			seen.add(event.titleId);
			return true;
		})
		.slice(0, limit);
}

/** Reads the `outcome` or `outcome:detail` message of a `search-result` event. */
function searchResultText(message: string | null, t: Translate): string {
	const [outcome = "", detail = null] = (message ?? "").split(":", 2);
	return waitingStatusDisplay(
		{ kind: "outcome", outcome: outcome as WaitingOutcome, detail },
		t,
	).text;
}

export type EventDisplay = {
	text: string;
	/** Second line: the release or the error. */
	detail: string | null;
	variant: "neutral" | "accent" | "success" | "warning" | "error";
};

const EVENT_VARIANTS: Partial<
	Record<WatchHistoryEvent["kind"], EventDisplay["variant"]>
> = {
	"torrent-updated": "accent",
	"progress-changed": "accent",
	"download-started": "accent",
	"next-season": "accent",
	completed: "success",
	downloaded: "success",
	finished: "success",
	"check-failed": "error",
	"add-failed": "error",
};

/** One history line in plain words. */
export function eventDisplay(
	event: Pick<
		WatchHistoryEvent,
		"kind" | "message" | "previousSize" | "newSize"
	>,
	t: Translate,
): EventDisplay {
	const variant = EVENT_VARIANTS[event.kind] ?? "neutral";
	switch (event.kind) {
		case "search-result":
			return {
				text: t("event.search-result", {
					result: searchResultText(event.message, t),
				}),
				detail: null,
				variant,
			};
		case "next-season":
			return {
				text: t("event.next-season", { season: event.message }),
				detail: null,
				variant,
			};
		case "torrent-updated": {
			const from = event.previousSize && formatBytes(event.previousSize);
			const to = event.newSize && formatBytes(event.newSize);
			return {
				text:
					// A few megabytes on a big pack round to the same number.
					from && to && from !== to
						? t("event.torrent-updated-size", { from, to })
						: t("event.torrent-updated"),
				detail: event.message,
				variant,
			};
		}
		default:
			return { text: t(`event.${event.kind}`), detail: event.message, variant };
	}
}

type Clock = { now: Date; bcp47: string };

/** What the calendar says about a watch in one phrase; null when it says nothing. */
export function calendarNote(
	item: WatchlistItem,
	t: Translate,
	{ now, bcp47 }: Clock,
): string | null {
	const { schedule } = item;
	if (!schedule) return null;
	const day = (date: string) => formatDay(date, now, bcp47);
	const upcoming = upcomingOf(item, now);
	if (upcoming) {
		const { what, date } = upcoming;
		switch (what.kind) {
			case "episode":
				return t("tracking.nextEpisode", {
					season: what.season,
					episode: what.episode,
					day: day(date),
				});
			case "premiere":
				return t("waitingFor", { day: day(date) });
			default:
				return t("digitalOn", { day: day(date) });
		}
	}
	if (item.kind === "tv") {
		if (item.watch !== "tracking" && item.watch !== "paused") return null;
		if (schedule.status === "Ended" || schedule.status === "Canceled") {
			return t(item.isPackDownloaded ? "tracking.kept" : "tracking.over");
		}
		return item.isPackDownloaded ? t("tracking.between") : null;
	}
	const released = schedule.digitalDate ?? schedule.releaseDate;
	return item.watch === "waiting" && released
		? t("releasedOn", { day: day(released) })
		: null;
}

/** When the next automatic check is, in words that hold for every state. */
export function nextCheckText(
	item: Pick<WatchlistItem, "watch" | "nextCheckAt">,
	t: Translate,
	{ now, bcp47 }: Clock,
): string {
	if (item.watch === "paused") return t("details.paused");
	if (!item.nextCheckAt) return t("details.notChecked");
	return new Date(item.nextCheckAt).getTime() - now.getTime() < 60_000
		? t("details.soonCheck")
		: formatRelativeTime(item.nextCheckAt, now, bcp47);
}
