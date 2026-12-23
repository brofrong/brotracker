import { describe, expect, test } from "bun:test";

import { nextNightlyRunAt, nextWatchlistSearchAt } from "./next-run";

const isWithinWindow = (date: Date) =>
	date.getHours() >= 3 && date.getHours() <= 4;

describe("nextNightlyRunAt", () => {
	test("before the window -> the window start of the same day", () => {
		expect(
			nextNightlyRunAt({
				now: new Date(2026, 11, 23, 1, 20, 5),
				isDue: false,
				isWithinWindow,
			}),
		).toEqual(new Date(2026, 11, 23, 3, 0, 0));
	});

	test("after the window -> the window start of the next day", () => {
		expect(
			nextNightlyRunAt({
				now: new Date(2026, 11, 23, 18, 45),
				isDue: false,
				isWithinWindow,
			}),
		).toEqual(new Date(2026, 11, 24, 3, 0, 0));
	});

	test("already ran inside the current window -> the next night", () => {
		expect(
			nextNightlyRunAt({
				now: new Date(2026, 11, 23, 3, 30),
				isDue: false,
				isWithinWindow,
			}),
		).toEqual(new Date(2026, 11, 24, 3, 0, 0));
	});

	test("due right now -> now", () => {
		const now = new Date(2026, 11, 23, 3, 30);
		expect(nextNightlyRunAt({ now, isDue: true, isWithinWindow })).toEqual(now);
	});

	test("a window that never opens -> null", () => {
		expect(
			nextNightlyRunAt({
				now: new Date(2026, 11, 23, 3, 30),
				isDue: false,
				isWithinWindow: () => false,
			}),
		).toBeNull();
	});
});

describe("nextWatchlistSearchAt", () => {
	const now = new Date("2026-12-23T12:00:00.000Z");

	test("never ran -> now", () => {
		expect(
			nextWatchlistSearchAt({ lastStartedAt: null, intervalHours: 6, now }),
		).toEqual(now);
	});

	test("last start plus the interval", () => {
		expect(
			nextWatchlistSearchAt({
				lastStartedAt: new Date("2026-12-23T10:00:00.000Z"),
				intervalHours: 6,
				now,
			}),
		).toEqual(new Date("2026-12-23T16:00:00.000Z"));
	});
});
