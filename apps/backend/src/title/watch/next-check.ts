import { NIGHT_WINDOW_START_HOUR } from "./nightly-worker";

const HOUR_MS = 60 * 60 * 1000;

/** When the waiting search runs next; "now" when it is due or has never run. */
export function nextWaitingCheck(input: {
	lastStartedAt: string | null;
	intervalHours: number;
	now: Date;
}): string {
	const due = input.lastStartedAt
		? new Date(input.lastStartedAt).getTime() + input.intervalHours * HOUR_MS
		: 0;
	return new Date(Math.max(due, input.now.getTime())).toISOString();
}

/** The start of the next nightly window, in the server's time zone like the worker itself. */
export function nextNightlyCheck(now: Date): string {
	const next = new Date(now);
	next.setHours(NIGHT_WINDOW_START_HOUR, 0, 0, 0);
	if (next <= now) {
		next.setDate(next.getDate() + 1);
	}
	return next.toISOString();
}
