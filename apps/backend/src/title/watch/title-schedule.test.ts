import { describe, expect, test } from "bun:test";

import {
	isScheduleStale,
	isSeriesOver,
	parseSchedule,
	seasonAfter,
} from "./title-schedule";

const NOW = "2026-12-23T12:00:00.000Z";

describe("parseSchedule", () => {
	test("film: the earliest digital or physical release anywhere", () => {
		expect(
			parseSchedule(
				"films",
				{
					status: "Released",
					release_date: "2026-07-16",
					release_dates: {
						results: [
							{
								release_dates: [
									{ type: 3, release_date: "2026-07-16T00:00:00.000Z" },
									{ type: 5, release_date: "2026-12-01T00:00:00.000Z" },
								],
							},
							{
								release_dates: [
									{ type: 4, release_date: "2026-11-10T00:00:00.000Z" },
								],
							},
						],
					},
				},
				NOW,
			),
		).toMatchObject({
			status: "Released",
			releaseDate: "2026-07-16",
			digitalDate: "2026-11-10",
		});
	});

	test("series: next episode and seasons without specials", () => {
		const schedule = parseSchedule(
			"tv",
			{
				status: "Returning Series",
				next_episode_to_air: {
					air_date: "2027-01-10",
					season_number: 3,
					episode_number: 1,
					name: "",
				},
				last_episode_to_air: {
					air_date: "2025-05-25",
					season_number: 2,
					episode_number: 7,
				},
				seasons: [
					{ season_number: 0, episode_count: 4 },
					{ season_number: 2, episode_count: 7, air_date: "2025-04-13" },
					{ season_number: 3, episode_count: 8, air_date: null },
				],
			},
			NOW,
		);
		expect(schedule.nextEpisode).toEqual({
			season: 3,
			episode: 1,
			airDate: "2027-01-10",
			name: null,
		});
		expect(schedule.seasons.map(({ number }) => number)).toEqual([2, 3]);
		expect(seasonAfter(schedule, 2)).toBe(3);
		expect(seasonAfter(schedule, 3)).toBeNull();
		expect(seasonAfter(schedule, null)).toBeNull();
	});
});

describe("isSeriesOver", () => {
	const withStatus = (status: string | null, fetchedAt = NOW) =>
		parseSchedule("tv", { status }, fetchedAt);

	test.each([
		["Ended", true],
		["Canceled", true],
		["Returning Series", false],
		["In Production", false],
		["Planned", false],
	])("%s", (status, expected) => {
		expect(isSeriesOver(withStatus(status), NOW)).toBe(expected);
	});

	test("unknown without data, without a status, or with old data", () => {
		expect(isSeriesOver(null, NOW)).toBeNull();
		expect(isSeriesOver(withStatus(null), NOW)).toBeNull();
		expect(
			isSeriesOver(withStatus("Ended", "2026-12-01T00:00:00.000Z"), NOW),
		).toBeNull();
	});

	test("an announced episode beats the status", () => {
		const schedule = withStatus("Ended");
		expect(
			isSeriesOver(
				{
					...schedule,
					nextEpisode: {
						season: 2,
						episode: 1,
						airDate: "2027-01-01",
						name: null,
					},
				},
				NOW,
			),
		).toBe(false);
	});

	test("is asked again within a day", () => {
		expect(isScheduleStale(null, NOW)).toBe(true);
		expect(isScheduleStale(withStatus("Ended"), NOW)).toBe(false);
		expect(
			isScheduleStale(withStatus("Ended", "2026-12-22T12:00:00.000Z"), NOW),
		).toBe(true);
	});
});
