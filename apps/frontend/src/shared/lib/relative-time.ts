const RELATIVE_UNITS: ReadonlyArray<[Intl.RelativeTimeFormatUnit, number]> = [
	["year", 365 * 24 * 3600],
	["month", 30 * 24 * 3600],
	["week", 7 * 24 * 3600],
	["day", 24 * 3600],
	["hour", 3600],
	["minute", 60],
	["second", 1],
];

/** "5 minutes ago" / "3 часа назад" for an ISO timestamp. */
export function formatRelativeTime(
	iso: string,
	now: Date,
	bcp47: string,
): string {
	const seconds = Math.round((new Date(iso).getTime() - now.getTime()) / 1000);
	const format = new Intl.RelativeTimeFormat(bcp47, { numeric: "auto" });
	const absolute = Math.abs(seconds);
	if (absolute < 45) {
		return format.format(0, "second");
	}
	for (const [unit, size] of RELATIVE_UNITS) {
		if (absolute >= size) {
			return format.format(Math.round(seconds / size), unit);
		}
	}
	return format.format(0, "second");
}

const DAY_MS = 86_400_000;
/** Further away a date says more than a number of days. */
const RELATIVE_DAYS = 13;
/** Within this many days a day and a month cannot be mistaken for another year. */
const UNAMBIGUOUS_DAYS = 300;

/** Whole calendar days from today to a `YYYY-MM-DD` date; negative when it has passed. */
export function daysUntil(date: string, now: Date): number {
	const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
	const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
	return Math.round((Date.UTC(year, month - 1, day) - today) / DAY_MS);
}

/** "завтра", "через 5 дней", "12 января", "12 января 2028 г." for a `YYYY-MM-DD` date. */
export function formatDay(date: string, now: Date, bcp47: string): string {
	const days = daysUntil(date, now);
	if (Math.abs(days) <= RELATIVE_DAYS) {
		return new Intl.RelativeTimeFormat(bcp47, { numeric: "auto" }).format(
			days,
			"day",
		);
	}
	return new Date(`${date}T00:00:00Z`).toLocaleDateString(bcp47, {
		day: "numeric",
		month: "long",
		year: Math.abs(days) < UNAMBIGUOUS_DAYS ? undefined : "numeric",
		timeZone: "UTC",
	});
}
