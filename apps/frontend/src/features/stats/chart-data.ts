const DAY_MS = 86_400_000;
const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"];

function addDays(date: string, days: number): string {
	return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS)
		.toISOString()
		.slice(0, 10);
}

/** Stretches of consecutive items without a record, as first/last keys. */
export function gapRuns<T>(
	items: readonly T[],
	keyOf: (item: T) => string,
	isKnown: (item: T) => boolean,
): { from: string; to: string }[] {
	const runs: { from: string; to: string }[] = [];
	let open = false;
	for (const item of items) {
		if (isKnown(item)) {
			open = false;
			continue;
		}
		const key = keyOf(item);
		const last = runs.at(-1);
		if (open && last) {
			last.to = key;
		} else {
			runs.push({ from: key, to: key });
			open = true;
		}
	}
	return runs;
}

/** Puts the days the server left out back in as nulls, so a line breaks there. */
export function fillDays(
	days: readonly { date: string; freeBytes: number }[],
): { date: string; freeBytes: number | null }[] {
	const byDate = new Map(days.map((day) => [day.date, day.freeBytes]));
	const last = days.at(-1)?.date;
	const filled: { date: string; freeBytes: number | null }[] = [];
	for (
		let date = days[0]?.date;
		date !== undefined && last !== undefined && date <= last;
		date = addDays(date, 1)
	) {
		filled.push({ date, freeBytes: byDate.get(date) ?? null });
	}
	return filled;
}

/** A point no line reaches: its neighbours are missing, so it needs a dot. */
export function isIsolated(
	values: readonly (number | null)[],
	index: number,
): boolean {
	return (
		values[index] != null &&
		values[index - 1] == null &&
		values[index + 1] == null
	);
}

/** 1–5 for a value's share of `max`; 0 when nothing moved. */
export function heatLevel(value: number, max: number): number {
	return value <= 0 || max <= 0
		? 0
		: Math.min(5, Math.max(1, Math.ceil((value / max) * 5)));
}

function unitIndex(bytes: number): number {
	return bytes < 1
		? 0
		: Math.min(
				Math.floor(Math.log(bytes) / Math.log(1024)),
				BYTE_UNITS.length - 1,
			);
}

/** Axis ticks at round numbers of KB/MB/GB; thousands-based ones read "47 GB". */
export function byteTicks(max: number): number[] {
	if (max <= 0) {
		return [0];
	}
	const unit = 1024 ** unitIndex(max);
	const rough = max / unit / 4;
	const power = 10 ** Math.floor(Math.log10(rough));
	const factor = [1, 2, 5, 10].find((step) => step * power >= rough) ?? 10;
	const step = factor * power;
	const count = Math.ceil(max / unit / step - 1e-9);
	return Array.from({ length: count + 1 }, (_, i) =>
		Math.round(i * step * unit),
	);
}

/**
 * Compact tick label in the unit of the axis `max`, so one axis has one unit.
 * The sign is dropped, charts draw downloads downwards.
 */
export function formatByteTick(value: number, max = value): string {
	const bytes = Math.abs(value);
	if (bytes === 0) {
		return "0";
	}
	const index = unitIndex(Math.max(bytes, Math.abs(max)));
	return `${Number((bytes / 1024 ** index).toFixed(1))} ${BYTE_UNITS[index]}`;
}
