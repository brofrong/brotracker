import type { AppRouter } from "@brotracker/backend/appRouter";
import type { inferRouterOutputs } from "@trpc/server";

import type { Translate } from "#/shared/i18n/translate";

type WorkersOutputs = inferRouterOutputs<AppRouter>["workers"];

export type Worker = WorkersOutputs["list"][number];
export type WorkerRun = WorkersOutputs["listRuns"][number];
export type WorkerLogLine = WorkerRun["log"][number];

export const RUN_STATUS_VARIANT = {
	running: "accent",
	succeeded: "success",
	failed: "error",
} as const satisfies Record<WorkerRun["status"], string>;

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(date: Date): number {
	return new Date(
		date.getFullYear(),
		date.getMonth(),
		date.getDate(),
	).getTime();
}

/** "сегодня, 03:00" near today, "02.12.2026, 03:05" otherwise; null for an invalid date. */
export function formatWhen(
	value: string | Date,
	bcp47: string,
	now: Date = new Date(),
): string | null {
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) {
		return null;
	}
	const time = date.toLocaleTimeString(bcp47, {
		hour: "2-digit",
		minute: "2-digit",
	});
	// Rounded, because a day is 23 or 25 hours long when the clocks change.
	const days = Math.round((startOfDay(date) - startOfDay(now)) / DAY_MS);
	const day =
		Math.abs(days) <= 1
			? new Intl.RelativeTimeFormat(bcp47, { numeric: "auto" }).format(
					days,
					"day",
				)
			: date.toLocaleDateString(bcp47, {
					day: "2-digit",
					month: "2-digit",
					year: "numeric",
				});
	return `${day}, ${time}`;
}

/** The scheduler checks on a tick, so a reached forecast means "any moment now". */
export function isNextRunDue(
	nextRunAt: string | Date,
	now: Date = new Date(),
): boolean {
	return new Date(nextRunAt).getTime() <= now.getTime();
}

export function formatRunDuration(
	startedAt: string | Date,
	finishedAt: string | Date | null,
	tCommon: Translate,
	now: Date = new Date(),
): string {
	const end = finishedAt === null ? now : new Date(finishedAt);
	const ms = Math.max(0, end.getTime() - new Date(startedAt).getTime());
	if (ms < 1000) {
		return tCommon("duration.ms", { ms });
	}
	const totalSeconds = Math.round(ms / 1000);
	if (totalSeconds < 60) {
		return tCommon("duration.seconds", { seconds: totalSeconds });
	}
	const totalMinutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;
	if (totalMinutes < 60) {
		return seconds === 0
			? tCommon("duration.minutesOnly", { minutes: totalMinutes })
			: tCommon("duration.minutesSeconds", { minutes: totalMinutes, seconds });
	}
	const hours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;
	return minutes === 0
		? tCommon("duration.hoursOnly", { hours })
		: tCommon("duration.hoursMinutes", { hours, minutes });
}

/** Plain text of the log: one line per entry, so line numbers match entries. */
export function logText(lines: WorkerLogLine[], bcp47: string): string {
	return lines
		.map((line) => {
			const time = new Date(line.ts).toLocaleTimeString(bcp47);
			const level = line.level === "info" ? "" : `${line.level.toUpperCase()} `;
			return `${time}  ${level}${line.message.replace(/\s*\n\s*/g, " ")}`;
		})
		.join("\n");
}

/** 1-based numbers of warnings and errors, to highlight in the log. */
export function problemLines(lines: WorkerLogLine[]): number[] {
	return lines.flatMap((line, index) =>
		line.level === "info" ? [] : [index + 1],
	);
}
