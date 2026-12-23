import { describe, expect, test } from "vitest";

import { countHeldSeasons, downloadableSeasons } from "./held-seasons";

describe("countHeldSeasons", () => {
	test("counts finished regular seasons only", () => {
		const seasons = [1, 2, 3, 4, 0].map((number) => ({ number }));
		expect(
			countHeldSeasons(seasons, {
				status: "downloaded",
				seasons: {
					0: { status: "downloaded", episodes: null },
					1: { status: "downloaded", episodes: null },
					2: { status: "downloaded", episodes: { have: 5, total: 13 } },
					3: { status: "downloading", episodes: null },
				},
			}),
		).toEqual({ have: 1, total: 4 });
	});

	test("nothing held without a library entry", () => {
		expect(countHeldSeasons([{ number: 1 }], undefined)).toEqual({
			have: 0,
			total: 1,
		});
	});
});

describe("downloadableSeasons", () => {
	const season = (number: number, year: number | null, episodes = 10) => ({
		number,
		year,
		episodes,
	});

	test("lists aired regular seasons, the newest first, and marks held ones", () => {
		expect(
			downloadableSeasons(
				[
					season(0, 2020),
					season(1, 2020),
					season(2, 2024),
					season(3, 2027),
					season(4, null),
				],
				{
					status: "downloaded",
					seasons: { 1: { status: "downloaded", episodes: null } },
				},
				2026,
			),
		).toEqual([
			{ number: 2, isHeld: false },
			{ number: 1, isHeld: true },
		]);
	});
});
