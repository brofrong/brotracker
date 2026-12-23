import { describe, expect, test } from "vitest";

import {
	formatBucket,
	formatChange,
	formatDay,
	formatDuration,
	formatHour,
	formatWeekday,
} from "./format";

const EN = "en-US";

test("calendar days never shift with the machine's time zone", () => {
	expect(formatDay("2026-12-01", EN)).toBe("Dec 1, 2026");
	expect(formatWeekday(1, EN)).toBe("Mon");
	expect(formatWeekday(7, EN)).toBe("Sun");
});

test("a bucket is a day with its weekday or a range", () => {
	expect(formatBucket({ start: "2026-12-23", end: "2026-12-23" }, EN)).toBe(
		"Wed, Dec 23, 2026",
	);
	expect(
		formatBucket({ start: "2026-12-21", end: "2026-12-27" }, EN).replace(
			/\s/g,
			" ",
		),
	).toBe("Dec 21 – 27, 2026");
});

describe("formatDuration", () => {
	test("keeps the two largest units", () => {
		expect(formatDuration(3 * 86_400 + 4 * 3600 + 59, EN)).toBe("3 days 4 hr");
		expect(formatDuration(2 * 3600 + 5 * 60, EN)).toBe("2 hr 5 min");
		expect(formatDuration(65, EN)).toBe("1 min 5 sec");
		expect(formatDuration(3600, EN)).toBe("1 hr");
		expect(formatDuration(0, EN)).toBe("0 sec");
	});
});

test("formatChange is signed and needs a base", () => {
	expect(formatChange(112, 100, EN)).toBe("+12%");
	expect(formatChange(50, 100, EN)).toBe("-50%");
	expect(formatChange(100, 100, EN)).toBe("0%");
	expect(formatChange(5, 0, EN)).toBeNull();
});

test("formatHour wraps at midnight", () => {
	expect(formatHour(23)).toBe("23:00–00:00");
});
