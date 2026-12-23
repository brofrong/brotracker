import type { Granularity } from "./stats.types";

const DAY_MS = 86_400_000;
const MAX_DAILY_SPAN = 92;
const MAX_WEEKLY_SPAN = 732;

/** Calendar date arithmetic on YYYY-MM-DD strings; no time zone involved. */
export function addDays(date: string, days: number): string {
	return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS)
		.toISOString()
		.slice(0, 10);
}

/** Days in `[from, to]`, both included. */
export function daySpan(from: string, to: string): number {
	return (
		(Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS +
		1
	);
}

/** Wall-clock time in `timezone`, as `YYYY-MM-DD HH:MM:SS`. */
export function localTimestamp(at: Date, timezone: string): string {
	return new Intl.DateTimeFormat("sv-SE", {
		timeZone: timezone,
		dateStyle: "short",
		timeStyle: "medium",
	}).format(at);
}

export function localDate(at: Date, timezone: string): string {
	return localTimestamp(at, timezone).slice(0, 10);
}

/**
 * True for IANA names only: Postgres reads a bare offset like "+03:00" with the
 * sign reversed, so offsets must not get through.
 */
export function isTimezone(value: string): boolean {
	if (!/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(value)) {
		return false;
	}
	try {
		new Intl.DateTimeFormat("en-US", { timeZone: value });
		return true;
	} catch {
		return false;
	}
}

/** Keeps a chart at a readable number of bars whatever the period. */
export function granularityFor(from: string, to: string): Granularity {
	const span = daySpan(from, to);
	if (span <= MAX_DAILY_SPAN) {
		return "day";
	}
	return span <= MAX_WEEKLY_SPAN ? "week" : "month";
}

function nextBucketStart(date: string, granularity: Granularity): string {
	if (granularity === "day") {
		return addDays(date, 1);
	}
	if (granularity === "week") {
		const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
		return addDays(date, 8 - weekday);
	}
	const [year = 0, month = 0] = date.split("-").map(Number);
	return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}

/** Calendar buckets covering `[from, to]`; the first and last may be partial. */
export function bucketRanges(
	from: string,
	to: string,
	granularity: Granularity,
): { start: string; end: string }[] {
	const ranges: { start: string; end: string }[] = [];
	for (let start = from; start <= to;) {
		const next = nextBucketStart(start, granularity);
		const end = addDays(next, -1);
		ranges.push({ start, end: end < to ? end : to });
		start = next;
	}
	return ranges;
}
