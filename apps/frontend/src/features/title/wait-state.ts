import type { AppRouter } from "@brotracker/backend/appRouter";
import type { inferRouterOutputs } from "@trpc/server";

import type { Translate } from "#/shared/i18n/translate";
import { daysUntil, formatDay } from "#/shared/lib/relative-time";

export type TitleWatchState =
	"waiting" | "downloading" | "tracking" | "paused" | "completed" | "off";

/** The watch with everything the «Жду» block shows about it. */
export type WaitItem = NonNullable<
	inferRouterOutputs<AppRouter>["title"]["waitDetails"]["item"]
>;

export type WaitStage = "downloading" | "tracking" | "completed";

export type WaitButtonState =
	{ kind: "add" } | { kind: "waiting" } | { kind: "stage"; stage: WaitStage };

export function waitButtonState(
	watch: { watch: TitleWatchState } | null,
): WaitButtonState {
	switch (watch?.watch) {
		case "waiting":
			return { kind: "waiting" };
		case "downloading":
			return { kind: "stage", stage: "downloading" };
		case "tracking":
		case "paused":
			return { kind: "stage", stage: "tracking" };
		case "completed":
			return { kind: "stage", stage: "completed" };
		default:
			return { kind: "add" };
	}
}

export type WaitAction = "wait" | "remove" | "none";

/** What tapping the «Жду» control does: add → wait, waiting → remove, stages are read-only. */
export function nextAction(state: WaitButtonState): WaitAction {
	switch (state.kind) {
		case "add":
			return "wait";
		case "waiting":
			return "remove";
		default:
			return "none";
	}
}

/** Only a film can be had twice: another release of a series is another Topic to follow. */
export function canWaitForOther(
	item: Pick<WaitItem, "kind" | "watch"> | null,
): boolean {
	return (
		item?.kind === "films" &&
		(item.watch === "downloading" || item.watch === "completed")
	);
}

export type WaitingAnswer = {
	text: string;
	variant: "neutral" | "warning" | "error";
};

/** What the trackers said last; keys live in the `watchlist` namespace. */
export function waitingAnswer(
	item: Pick<WaitItem, "waitingOutcome" | "waitingOutcomeDetail" | "lastError">,
	t: Translate,
): WaitingAnswer {
	const { waitingOutcome: outcome, waitingOutcomeDetail: best } = item;
	if (outcome === null) {
		return item.lastError
			? { text: item.lastError, variant: "error" }
			: { text: t("notChecked"), variant: "neutral" };
	}
	// Without a parsed resolution naming one would be false.
	const key =
		outcome === "below-resolution" && best === null
			? "belowResolutionUnknown"
			: outcome;
	return {
		text: t(`outcome.${key}`, { best }),
		variant: outcome === "search-failed" ? "error" : "warning",
	};
}

/** The release nearest to the rules (the search puts it first). */
export function closestRejected(findings: WaitItem["findings"]) {
	return findings?.rejected[0] ?? null;
}

/** When the film comes out, or came out; keys live in the `watchlist` namespace. */
export function releaseNote(
	schedule: WaitItem["schedule"],
	t: Translate,
	now: Date,
	bcp47: string,
): string | null {
	if (!schedule) return null;
	const { releaseDate, digitalDate } = schedule;
	const day = (date: string) => ({ day: formatDay(date, now, bcp47) });
	const isAhead = (date: string) => daysUntil(date, now) >= 0;
	if (releaseDate && isAhead(releaseDate)) {
		return t("waitingFor", day(releaseDate));
	}
	if (digitalDate && isAhead(digitalDate)) {
		return t("digitalOn", day(digitalDate));
	}
	const released = digitalDate ?? releaseDate;
	return released ? t("releasedOn", day(released)) : null;
}

/**
 * The series «Следить» panel. Hidden while the series waits for a release:
 * «Жду» owns that row, and following now would attach a topic behind its back.
 */
export function showsWatchPanel(
	facet: "films" | "tv" | null,
	watch: { watch: TitleWatchState } | null,
): boolean {
	return facet === "tv" && watch?.watch !== "waiting";
}

/** «Жду» needs a TMDB title whose metadata loaded fully (the backend refuses otherwise). */
export function canWaitFor(input: {
	titleId: string;
	facet: "films" | "tv" | null;
	metaStatus: string;
}): boolean {
	return (
		input.titleId.startsWith("tmdb:") &&
		input.facet != null &&
		input.metaStatus === "ok"
	);
}

/** CSS time ("410ms", "0.25s") → milliseconds; `fallbackMs` when unparseable. */
export function parseCssDuration(value: string, fallbackMs: number): number {
	const match = /^(\d*\.?\d+)(ms|s)$/.exec(value.trim());
	if (!match) {
		return fallbackMs;
	}
	const amount = Number(match[1]);
	return match[2] === "s" ? amount * 1000 : amount;
}

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** canvas-confetti only understands hex; keep the tokens that resolve to one. */
export function confettiColors(
	token: (name: string) => string,
	names: readonly string[],
): string[] {
	return names
		.map((name) => token(name).trim())
		.filter((value) => HEX_COLOR.test(value));
}
