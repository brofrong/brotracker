/**
 * Read-only forecasts of the next scheduled run, shown in the workers UI.
 * They mirror the schedulers' own gates and never start anything.
 */

const HOUR_MS = 60 * 60 * 1000;
/** Two days of hourly steps always cover the rest of this night and the next one. */
const MAX_HOURS_AHEAD = 48;

/**
 * Start of the next nightly window. `isDue` means the scheduler would run on
 * its next tick; otherwise the current window, if any, is already used up.
 */
export function nextNightlyRunAt(input: {
	now: Date;
	isDue: boolean;
	isWithinWindow: (date: Date) => boolean;
}): Date | null {
	if (input.isDue) {
		return input.now;
	}
	let wasWithin = input.isWithinWindow(input.now);
	const hour = new Date(input.now);
	hour.setMinutes(0, 0, 0);
	for (let step = 1; step <= MAX_HOURS_AHEAD; step += 1) {
		const candidate = new Date(hour.getTime() + step * HOUR_MS);
		const isWithin = input.isWithinWindow(candidate);
		if (isWithin && !wasWithin) {
			return candidate;
		}
		wasWithin = isWithin;
	}
	return null;
}

/** The watchlist search is due `intervalHours` after its last start. */
export function nextWatchlistSearchAt(input: {
	lastStartedAt: Date | null;
	intervalHours: number;
	now: Date;
}): Date {
	if (input.lastStartedAt === null) {
		return input.now;
	}
	return new Date(
		input.lastStartedAt.getTime() + input.intervalHours * HOUR_MS,
	);
}
