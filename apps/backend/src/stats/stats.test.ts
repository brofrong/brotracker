import { describe, expect, test } from "bun:test";

import {
	bestDay,
	createStats,
	findBusiestHour,
	forecastDisk,
	longestUploadStreak,
	traffic,
} from "./stats";
import type { Counters, StatsDeps, StatsRepository } from "./stats.types";

const GB = 1024 ** 3;

function counters(down: number, up: number): Counters {
	return { downloadedBytes: down, uploadedBytes: up };
}

/** Readings by local moment; anything else is unknown. */
function createDeps(
	readings: Record<string, Counters>,
	overrides: Partial<StatsRepository> = {},
	deps: Partial<StatsDeps> = {},
) {
	const asked: string[][] = [];
	const repo: StatsRepository = {
		countersAt: async ({ moments }) => {
			asked.push(moments);
			return moments.map((moment) => readings[moment] ?? null);
		},
		latestCounters: async () => null,
		recordingStart: async () => ({
			firstDay: null,
			firstHourlyDay: null,
			firstHour: null,
		}),
		speeds: async () => new Map(),
		hours: async () => [],
		library: async () => {
			throw new Error("not used");
		},
		disk: async () => ({
			days: [],
			since: null,
			trend: null,
			latestFreeBytes: null,
		}),
		waiting: async () => {
			throw new Error("not used");
		},
		workers: async () => [],
		peakSpeeds: async () => ({
			peakDownloadSpeed: null,
			peakUploadSpeed: null,
		}),
		averageFilmBytes: async () => null,
		...overrides,
	};
	const stats = createStats({
		repo,
		loadPresets: async () => [],
		diskSpace: async () => null,
		// 2026-12-23 01:30 in Moscow, still the 22nd in UTC.
		now: () => new Date("2026-12-22T22:30:00Z"),
		...deps,
	});
	return { stats, asked };
}

const MOSCOW = "Europe/Moscow";

describe("traffic report", () => {
	test("splits the period into the viewer's days, today included", async () => {
		const { stats } = createDeps({
			"2026-12-21": counters(100, 10),
			"2026-12-22": counters(150, 40),
			"2026-12-23": counters(150, 90),
			"2026-12-24": counters(170, 95),
		});
		const report = await stats.traffic({
			from: "2026-12-21",
			to: null,
			timezone: MOSCOW,
		});
		expect(report.to).toBe("2026-12-23");
		expect(
			report.buckets.map((b) => [b.start, b.downloadedBytes, b.uploadedBytes]),
		).toEqual([
			["2026-12-21", 50, 30],
			["2026-12-22", 0, 50],
			["2026-12-23", 20, 5],
		]);
		expect(report.totals).toEqual({ ...counters(70, 85), ratio: 85 / 70 });
		expect(report.unassigned).toEqual(counters(0, 0));
	});

	test("a counter reset loses its own day, not the whole period", async () => {
		const { stats } = createDeps({
			"2026-12-20": counters(100, 10),
			"2026-12-21": counters(150, 40),
			"2026-12-22": counters(5, 1),
			"2026-12-23": counters(25, 11),
			"2026-12-24": counters(30, 11),
		});
		const report = await stats.traffic({
			from: "2026-12-20",
			to: null,
			timezone: MOSCOW,
		});
		expect(report.buckets.map((b) => b.downloadedBytes)).toEqual([
			50,
			null,
			20,
			5,
		]);
		expect(report.totals).toEqual({ ...counters(75, 40), ratio: 40 / 75 });
		expect(report.unassigned).toEqual(counters(0, 0));
	});

	test("days without a reading stay unknown, and their traffic is reported apart", async () => {
		const { stats } = createDeps({
			"2026-12-20": counters(0, 0),
			"2026-12-21": counters(10, 1),
			// 22nd not recorded
			"2026-12-23": counters(60, 6),
			"2026-12-24": counters(61, 7),
		});
		const report = await stats.traffic({
			from: "2026-12-20",
			to: null,
			timezone: MOSCOW,
		});
		expect(report.buckets.map((b) => b.downloadedBytes)).toEqual([
			10,
			null,
			null,
			1,
		]);
		expect(report.totals).toMatchObject(counters(61, 7));
		expect(report.unassigned).toEqual(counters(50, 5));
	});

	test("a month missing its first or last days keeps the days it has", async () => {
		const { stats } = createDeps(
			{
				"2023-01-20": counters(100, 10),
				"2023-01-31": counters(150, 40),
				// 1 February not recorded: neither month has that edge
				"2023-02-03": counters(180, 50),
				"2023-03-01": counters(280, 90),
				"2023-04-01": counters(300, 95),
			},
			{
				recordingStart: async () => ({
					firstDay: "2023-01-19",
					firstHourlyDay: null,
					firstHour: null,
				}),
			},
		);
		const report = await stats.traffic({
			from: null,
			to: "2025-12-31",
			timezone: MOSCOW,
		});
		expect(report.granularity).toBe("month");
		expect(
			report.buckets
				.slice(0, 4)
				.map((b) => [b.start, b.end, b.downloadedBytes, b.isPartial, b.ratio]),
		).toEqual([
			["2023-01-19", "2023-01-31", 50, true, 40 / 150],
			["2023-02-01", "2023-02-28", 100, true, 90 / 280],
			["2023-03-01", "2023-03-31", 20, false, 95 / 300],
			["2023-04-01", "2023-04-30", null, false, null],
		]);
		expect(report.unassigned).toEqual(counters(30, 10));
	});

	test("compares with an equally long stretch, cut at the same time of day", async () => {
		const { stats, asked } = createDeps({
			"2026-12-10": counters(100, 100),
			"2026-12-16 01:30:00": counters(130, 160),
		});
		const report = await stats.traffic({
			from: "2026-12-17",
			to: null,
			timezone: MOSCOW,
		});
		expect(asked[0]?.slice(-2)).toEqual(["2026-12-10", "2026-12-16 01:30:00"]);
		expect(report.previous).toEqual(counters(30, 60));
	});

	test("a finished period is compared up to its end", async () => {
		const { stats, asked } = createDeps({});
		const report = await stats.traffic({
			from: "2026-12-01",
			to: "2026-12-07",
			timezone: MOSCOW,
		});
		expect(asked[0]?.slice(-2)).toEqual(["2026-11-24", "2026-12-01 00:00:00"]);
		expect(report.previous).toBeNull();
	});

	test("all time starts at the first record", async () => {
		const { stats } = createDeps(
			{},
			{
				recordingStart: async () => ({
					firstDay: "2026-12-20",
					firstHourlyDay: "2026-12-19",
					firstHour: "2026-12-19T10:00:00Z",
				}),
			},
		);
		const report = await stats.traffic({
			from: null,
			to: null,
			timezone: MOSCOW,
		});
		expect(report.from).toBe("2026-12-19");
	});

	test("an empty database gives an empty report, not zeros", async () => {
		const { stats } = createDeps({});
		const report = await stats.traffic({
			from: null,
			to: null,
			timezone: MOSCOW,
		});
		expect(report.totals).toBeNull();
		expect(report.allTime).toBeNull();
		expect(report.busiestHour).toBeNull();
		expect(report.buckets).toEqual([
			{
				start: "2026-12-23",
				end: "2026-12-23",
				downloadedBytes: null,
				uploadedBytes: null,
				isPartial: false,
				ratio: null,
				downloadSpeed: null,
				uploadSpeed: null,
			},
		]);
	});
});

describe("traffic", () => {
	test("is unknown after a counter reset", () => {
		expect(traffic(counters(10, 10), counters(5, 20))).toBeNull();
	});
});

describe("findBusiestHour", () => {
	test("weighs weekdays by how long each was observed", () => {
		const cell = { weekday: 1, sumDownloadSpeed: 0 };
		expect(
			findBusiestHour([
				{ ...cell, hour: 9, samples: 1, sumUploadSpeed: 100 },
				{ ...cell, weekday: 2, hour: 9, samples: 99, sumUploadSpeed: 0 },
				{ ...cell, hour: 21, samples: 10, sumUploadSpeed: 200 },
			]),
		).toEqual({ hour: 21, averageSpeed: 20 });
	});

	test("is null when nothing moved", () => {
		expect(
			findBusiestHour([
				{
					weekday: 1,
					hour: 1,
					samples: 5,
					sumDownloadSpeed: 0,
					sumUploadSpeed: 0,
				},
			]),
		).toBeNull();
	});
});

const TODAY = "2026-12-23";

describe("forecastDisk", () => {
	test("divides free space by the daily loss", () => {
		expect(
			forecastDisk(100 * GB, { bytesPerDay: -4 * GB, spanDays: 29.6 }, TODAY),
		).toEqual({
			kind: "fills",
			days: 25,
			date: "2027-01-17",
			bytesPerDay: 4 * GB,
			basedOnDays: 30,
		});
	});

	test("does not promise a date when space grows or barely shrinks", () => {
		const stable = { kind: "stable", basedOnDays: 10 } as const;
		expect(
			forecastDisk(100 * GB, { bytesPerDay: GB, spanDays: 10 }, TODAY),
		).toEqual(stable);
		expect(
			forecastDisk(100 * GB, { bytesPerDay: -1, spanDays: 10 }, TODAY),
		).toEqual(stable);
	});

	test("waits for three days of records", () => {
		const collecting = { kind: "collecting" } as const;
		expect(
			forecastDisk(100 * GB, { bytesPerDay: -GB, spanDays: 2.9 }, TODAY),
		).toEqual(collecting);
		expect(forecastDisk(100 * GB, null, TODAY)).toEqual(collecting);
		expect(
			forecastDisk(null, { bytesPerDay: -GB, spanDays: 9 }, TODAY),
		).toEqual(collecting);
	});
});

describe("records", () => {
	const days = [
		{ date: "2026-12-01", traffic: counters(5, 1) },
		{ date: "2026-12-02", traffic: counters(9, 2) },
		{ date: "2026-12-03", traffic: null },
		{ date: "2026-12-04", traffic: counters(0, 3) },
		{ date: "2026-12-05", traffic: counters(0, 8) },
		{ date: "2026-12-06", traffic: counters(0, 1) },
		{ date: "2026-12-07", traffic: counters(0, 0) },
	];

	test("finds the best day per direction", () => {
		expect(bestDay(days, "downloadedBytes")).toEqual({
			date: "2026-12-02",
			value: 9,
		});
		expect(bestDay(days, "uploadedBytes")?.date).toBe("2026-12-05");
		expect(bestDay([], "uploadedBytes")).toBeNull();
	});

	test("unrecorded and idle days break the upload streak", () => {
		expect(longestUploadStreak(days)).toEqual({
			days: 3,
			from: "2026-12-04",
			to: "2026-12-06",
		});
		expect(longestUploadStreak([])).toBeNull();
	});

	test("counts uploads in average films", async () => {
		const { stats } = createDeps(
			{},
			{
				latestCounters: async () => counters(1, 95 * GB),
				averageFilmBytes: async () => 10 * GB,
			},
		);
		const report = await stats.records({ timezone: MOSCOW });
		expect(report.uploadedInFilms).toEqual({ count: 9, filmBytes: 10 * GB });
	});
});

describe("disk report", () => {
	test("falls back to the last recorded free space", async () => {
		const { stats } = createDeps(
			{},
			{
				disk: async () => ({
					days: [],
					since: null,
					trend: null,
					latestFreeBytes: 7,
				}),
			},
		);
		expect(await stats.disk({ timezone: MOSCOW })).toMatchObject({
			freeBytes: 7,
			totalBytes: null,
			forecast: { kind: "collecting" },
		});
	});
});
