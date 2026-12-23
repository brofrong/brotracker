import { describe, expect, test } from "vitest";

import type { Translate } from "#/shared/i18n/translate";

import {
	formatRunDuration,
	formatWhen,
	isNextRunDue,
	logText,
	problemLines,
} from "./worker-view";

const now = new Date(2026, 11, 23, 14, 30);

describe("formatWhen", () => {
	test("names yesterday, today and tomorrow", () => {
		expect(formatWhen(new Date(2026, 11, 22, 23, 59), "ru-RU", now)).toBe(
			"вчера, 23:59",
		);
		expect(formatWhen(new Date(2026, 11, 23, 3, 0), "ru-RU", now)).toBe(
			"сегодня, 03:00",
		);
		expect(formatWhen(new Date(2026, 11, 24, 3, 0), "ru-RU", now)).toBe(
			"завтра, 03:00",
		);
	});

	test("follows the locale", () => {
		expect(formatWhen(new Date(2026, 11, 24, 3, 0), "en-US", now)).toMatch(
			/^tomorrow, 0?3:00\sAM$/,
		);
	});

	test("shows the date of other days and accepts ISO strings", () => {
		const iso = new Date(2026, 11, 2, 3, 5).toISOString();
		expect(formatWhen(iso, "ru-RU", now)).toBe("02.12.2026, 03:05");
	});

	test("an invalid date is null", () => {
		expect(formatWhen("nope", "ru-RU", now)).toBeNull();
	});
});

describe("isNextRunDue", () => {
	test("due once the forecast is not in the future", () => {
		expect(isNextRunDue(new Date(2026, 11, 23, 14, 30), now)).toBe(true);
		expect(isNextRunDue(new Date(2026, 11, 23, 14, 31), now)).toBe(false);
	});
});

describe("formatRunDuration", () => {
	const t = ((key: string, options?: Record<string, unknown>) =>
		`${key} ${JSON.stringify(options)}`) as Translate;
	const start = new Date(2026, 11, 23, 3, 0, 0);
	const after = (ms: number) => new Date(start.getTime() + ms);

	test("picks the unit by length", () => {
		expect(formatRunDuration(start, after(120), t, now)).toBe(
			'duration.ms {"ms":120}',
		);
		expect(formatRunDuration(start, after(42_000), t, now)).toBe(
			'duration.seconds {"seconds":42}',
		);
		expect(formatRunDuration(start, after(125_000), t, now)).toBe(
			'duration.minutesSeconds {"minutes":2,"seconds":5}',
		);
		expect(formatRunDuration(start, after(3_600_000), t, now)).toBe(
			'duration.hoursOnly {"hours":1}',
		);
	});

	test("an open run counts up to now", () => {
		expect(formatRunDuration(start, null, t, after(5_000))).toBe(
			'duration.seconds {"seconds":5}',
		);
	});
});

describe("run log", () => {
	const lines = [
		{
			ts: new Date(2026, 11, 23, 3, 0, 1).toISOString(),
			level: "info" as const,
			message: "start",
		},
		{
			ts: new Date(2026, 11, 23, 3, 0, 2).toISOString(),
			level: "error" as const,
			message: "tracker is down",
		},
	];

	test("one text line per entry, with the level of problems", () => {
		expect(logText(lines, "ru-RU")).toBe(
			"03:00:01  start\n03:00:02  ERROR tracker is down",
		);
	});

	test("line breaks inside a message do not shift the highlight", () => {
		const multiline = [{ ...lines[0]!, message: "a\nb" }, lines[1]!];
		expect(logText(multiline, "ru-RU").split("\n")).toHaveLength(2);
		expect(problemLines(multiline)).toEqual([2]);
	});
});
