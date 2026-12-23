import type { Granularity } from "./types";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** `date` is a calendar day; UTC on both ends keeps it that day everywhere. */
function utcDate(date: string): Date {
	return new Date(`${date}T00:00:00Z`);
}

export function formatDay(
	date: string,
	bcp47: string,
	options: Intl.DateTimeFormatOptions = {
		day: "numeric",
		month: "short",
		year: "numeric",
	},
): string {
	return new Intl.DateTimeFormat(bcp47, {
		...options,
		timeZone: "UTC",
	}).format(utcDate(date));
}

/** Short label under a bar. */
export function formatBucketTick(
	start: string,
	granularity: Granularity,
	bcp47: string,
): string {
	return formatDay(
		start,
		bcp47,
		granularity === "month"
			? { month: "short", year: "2-digit" }
			: { day: "numeric", month: "short" },
	);
}

/** Full label in tooltips and the table: a day with its weekday, or a range. */
export function formatBucket(
	bucket: { start: string; end: string },
	bcp47: string,
): string {
	if (bucket.start === bucket.end) {
		return formatDay(bucket.start, bcp47, {
			weekday: "short",
			day: "numeric",
			month: "short",
			year: "numeric",
		});
	}
	return new Intl.DateTimeFormat(bcp47, {
		day: "numeric",
		month: "short",
		year: "numeric",
		timeZone: "UTC",
	}).formatRange(utcDate(bucket.start), utcDate(bucket.end));
}

/** A moment (ISO) as the viewer's local date. */
export function formatMoment(iso: string, bcp47: string): string {
	return new Date(iso).toLocaleDateString(bcp47, {
		day: "numeric",
		month: "short",
		year: "numeric",
	});
}

type DurationUnit = "day" | "hour" | "minute" | "second";

/** The two largest units: "3 days 4 hr", "2 min 5 sec". */
export function formatDuration(seconds: number, bcp47: string): string {
	const total = Math.max(0, Math.round(seconds));
	const parts: [number, DurationUnit][] = [
		[Math.floor(total / DAY), "day"],
		[Math.floor((total % DAY) / HOUR), "hour"],
		[Math.floor((total % HOUR) / MINUTE), "minute"],
		[total % MINUTE, "second"],
	];
	const largest = parts.findIndex(([value]) => value > 0);
	return parts
		.slice(largest === -1 ? 3 : largest)
		.slice(0, 2)
		.filter(([value], index) => index === 0 || value > 0)
		.map(([value, unit]) =>
			value.toLocaleString(bcp47, {
				style: "unit",
				unit,
				unitDisplay: "short",
			}),
		)
		.join(" ");
}

export function formatNumber(value: number, bcp47: string): string {
	return value.toLocaleString(bcp47);
}

export function formatRatio(value: number, bcp47: string): string {
	return value.toLocaleString(bcp47, {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	});
}

export function formatShare(value: number, bcp47: string): string {
	return value.toLocaleString(bcp47, {
		style: "percent",
		maximumFractionDigits: 0,
	});
}

/** Signed change against `before`, e.g. "+12%"; null when there is no base. */
export function formatChange(
	current: number,
	before: number,
	bcp47: string,
): string | null {
	return before > 0
		? (current / before - 1).toLocaleString(bcp47, {
				style: "percent",
				maximumFractionDigits: 0,
				signDisplay: "exceptZero",
			})
		: null;
}

/** "18:00–19:00". */
export function formatHour(hour: number): string {
	const pad = (value: number) => String(value).padStart(2, "0");
	return `${pad(hour)}:00–${pad((hour + 1) % 24)}:00`;
}

/** ISO weekday (1 = Monday) in the reader's language. */
export function formatWeekday(weekday: number, bcp47: string): string {
	// 2024-01-01 was a Monday.
	return formatDay(`2024-01-0${weekday}`, bcp47, { weekday: "short" });
}
