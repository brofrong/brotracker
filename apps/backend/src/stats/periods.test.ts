import { describe, expect, test } from "bun:test";

import {
	addDays,
	bucketRanges,
	daySpan,
	granularityFor,
	isTimezone,
	localDate,
	localTimestamp,
} from "./periods";

describe("calendar dates", () => {
	test("adds days across months, years and daylight saving changes", () => {
		expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
		expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
		expect(addDays("2026-03-28", 2)).toBe("2026-03-30");
	});

	test("counts both ends of a span", () => {
		expect(daySpan("2026-12-01", "2026-12-01")).toBe(1);
		expect(daySpan("2026-12-01", "2026-12-30")).toBe(30);
	});

	test("reads the wall clock of a time zone", () => {
		const at = new Date("2026-12-22T21:30:05Z");
		expect(localTimestamp(at, "Europe/Moscow")).toBe("2026-12-23 00:30:05");
		expect(localDate(at, "UTC")).toBe("2026-12-22");
		expect(localDate(at, "America/New_York")).toBe("2026-12-22");
	});
});

describe("isTimezone", () => {
	test("accepts IANA names", () => {
		for (const name of ["UTC", "Europe/Moscow", "Etc/GMT+3"]) {
			expect(isTimezone(name)).toBe(true);
		}
	});

	test("rejects offsets, which Postgres reads with the sign reversed, and junk", () => {
		for (const name of ["+03:00", "-05", "", "Mars/Base", "UTC'; --"]) {
			expect(isTimezone(name)).toBe(false);
		}
	});
});

describe("buckets", () => {
	test("picks days, weeks or months by length", () => {
		expect(granularityFor("2026-12-01", "2026-12-30")).toBe("day");
		expect(granularityFor("2026-10-01", "2026-12-31")).toBe("day");
		expect(granularityFor("2026-01-01", "2026-12-31")).toBe("week");
		expect(granularityFor("2023-01-01", "2026-12-31")).toBe("month");
	});

	test("weeks start on Monday, with partial weeks at both ends", () => {
		// 2026-12-02 is a Wednesday.
		expect(bucketRanges("2026-12-02", "2026-12-15", "week")).toEqual([
			{ start: "2026-12-02", end: "2026-12-06" },
			{ start: "2026-12-07", end: "2026-12-13" },
			{ start: "2026-12-14", end: "2026-12-15" },
		]);
	});

	test("months follow the calendar", () => {
		expect(bucketRanges("2026-11-20", "2027-01-05", "month")).toEqual([
			{ start: "2026-11-20", end: "2026-11-30" },
			{ start: "2026-12-01", end: "2026-12-31" },
			{ start: "2027-01-01", end: "2027-01-05" },
		]);
	});

	test("a single day is one bucket", () => {
		expect(bucketRanges("2026-12-23", "2026-12-23", "day")).toEqual([
			{ start: "2026-12-23", end: "2026-12-23" },
		]);
	});
});
