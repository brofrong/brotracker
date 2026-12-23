import { describe, expect, test } from "bun:test";

import { nextNightlyCheck, nextWaitingCheck } from "./next-check";

describe("next checks", () => {
	const now = new Date("2026-12-23T12:00:00.000Z");

	test("waiting search: interval after the last start, now when overdue or never run", () => {
		expect(
			nextWaitingCheck({
				lastStartedAt: "2026-12-23T10:00:00.000Z",
				intervalHours: 6,
				now,
			}),
		).toBe("2026-12-23T16:00:00.000Z");
		for (const lastStartedAt of [null, "2026-12-20T10:00:00.000Z"]) {
			expect(nextWaitingCheck({ lastStartedAt, intervalHours: 6, now })).toBe(
				now.toISOString(),
			);
		}
	});

	test("nightly: today before 3:00, tomorrow after", () => {
		expect(new Date(nextNightlyCheck(new Date(2026, 11, 23, 1, 30)))).toEqual(
			new Date(2026, 11, 23, 3),
		);
		expect(new Date(nextNightlyCheck(new Date(2026, 11, 31, 12)))).toEqual(
			new Date(2027, 0, 1, 3),
		);
	});
});
