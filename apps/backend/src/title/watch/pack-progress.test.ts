import { describe, expect, test } from "bun:test";

import { type PackFile, packProgress, parseEpisodeFile } from "./pack-progress";
import { parseSchedule } from "./title-schedule";

const NOW = "2026-12-23T12:00:00.000Z";

const video = (name: string, overrides: Partial<PackFile> = {}): PackFile => ({
	path: name.split("/"),
	included: true,
	done: true,
	playable: true,
	isSample: false,
	...overrides,
});

const season = (count: number, number = 1) =>
	Array.from({ length: count }, (_, index) =>
		video(
			`Show.S${String(number).padStart(2, "0")}E${String(index + 1).padStart(2, "0")}.1080p.mkv`,
		),
	);

const schedule = (...counts: number[]) =>
	parseSchedule(
		"tv",
		{
			status: "Ended",
			seasons: counts.map((episode_count, index) => ({
				season_number: index + 1,
				episode_count,
			})),
		},
		NOW,
	);

const pack = (
	files: PackFile[],
	overrides: Partial<Parameters<typeof packProgress>[0]> & {
		releaseTitle?: string;
	} = {},
) => {
	const { releaseTitle = null, ...input } = overrides;
	return packProgress({
		facts: { releaseTitle, torrentName: "Show", files },
		season: null,
		schedule: schedule(8, 10),
		isDownloaded: true,
		...input,
	});
};

describe("parseEpisodeFile", () => {
	test.each([
		["Show.S02E05.1080p.WEB-DL.x264.mkv", 2, [5]],
		["Show.S01E01-E02.mkv", 1, [1, 2]],
		["Show.S01E01E02.mkv", 1, [1, 2]],
		["Show.S01E01-1080p.mkv", 1, [1]],
		["Show 1x07.avi", 1, [7]],
		["Season 3/05. Название.mkv", 3, [5]],
		["Сезон 2/Серия 04.mkv", 2, [4]],
		["03 серия.mkv", null, [3]],
	])("%s", (name, expectedSeason, episodes) => {
		expect(parseEpisodeFile(name.split("/"))).toEqual({
			season: expectedSeason,
			episodes,
		});
	});

	test("a video that is no episode", () => {
		expect(parseEpisodeFile(["Making of.mkv"])).toBeNull();
		expect(parseEpisodeFile(["Trailer 1920x1080.mkv"])).toBeNull();
	});
});

describe("packProgress", () => {
	test("a whole season by TMDB's count", () => {
		expect(pack(season(8))).toEqual({
			season: 1,
			episodes: { have: 8, total: 8 },
			isWhole: true,
		});
	});

	test("one episode short, even with an extra video in the pack", () => {
		expect(pack([...season(7), video("Making of.mkv")])).toMatchObject({
			episodes: { have: 7, total: 8 },
			isWhole: false,
		});
	});

	test("still downloading, or an episode left out by the person", () => {
		expect(pack(season(8), { isDownloaded: false }).isWhole).toBe(false);
		const files = season(8);
		files[3] = video("Show.S01E04.mkv", { included: false, done: false });
		expect(pack(files)).toMatchObject({
			episodes: { have: 7, total: 8 },
			isWhole: false,
		});
	});

	test("several seasons: all of them must be whole", () => {
		expect(pack([...season(8, 1), ...season(10, 2)])).toMatchObject({
			season: null,
			episodes: { have: 18, total: 18 },
			isWhole: true,
		});
		expect(pack([...season(8, 1), ...season(9, 2)]).isWhole).toBe(false);
	});

	test("the tracker's marker is enough without TMDB", () => {
		expect(
			pack(season(6), {
				schedule: null,
				releaseTitle: "Шоу / Show / Сезон: 1 / Серии: 1-6 из 6 [2026]",
			}),
		).toMatchObject({ episodes: { have: 6, total: 6 }, isWhole: true });
	});

	test("a tracker title newer than the torrent does not make it whole", () => {
		expect(
			pack(season(6), {
				releaseTitle: "Шоу / Show / Сезон: 1 / Серии: 1-8 из 8 [2026]",
			}),
		).toMatchObject({ episodes: { have: 6, total: 8 }, isWhole: false });
	});

	test("nothing to go by is not whole", () => {
		expect(pack([video("a.mkv"), video("b.mkv")])).toEqual({
			season: null,
			episodes: null,
			isWhole: false,
		});
		expect(pack([]).isWhole).toBe(false);
	});
});
