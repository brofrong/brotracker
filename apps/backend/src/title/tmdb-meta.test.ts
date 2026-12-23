import { describe, expect, test } from "bun:test";

import {
	parseKeyCrew,
	parseMovieDetails,
	parseRecommendations,
	parseSeasonList,
	parseTvDetails,
} from "./tmdb-meta";

const credits = () => ({ cast: [], crew: [] });

describe("parseMovieDetails names", () => {
	test("picks original title and RU alternative names, deduped and excluding main/original", () => {
		const result = parseMovieDetails(
			{
				title: "Одиссея",
				original_title: "The Odyssey",
				alternative_titles: {
					titles: [
						{ iso_3166_1: "RU", title: "Одиссей" },
						{ iso_3166_1: "RU", title: "одиссея" },
						{ iso_3166_1: "US", title: "Odyssey" },
					],
				},
				translations: {
					translations: [
						{
							iso_639_1: "ru",
							iso_3166_1: "RU",
							data: { title: "Одиссея Нолана" },
						},
					],
				},
			},
			credits(),
		);

		expect(result.originalName).toBe("The Odyssey");
		expect(result.alternativeNames).toEqual(["Одиссея Нолана", "Одиссей"]);
	});

	test("fetched in English: alternative names use the RU translation, not the English title", () => {
		const result = parseMovieDetails(
			{
				title: "The Odyssey",
				original_title: "The Odyssey",
				alternative_titles: { titles: [] },
				translations: {
					translations: [
						{
							iso_639_1: "ru",
							iso_3166_1: "RU",
							data: { title: "Одиссея" },
						},
					],
				},
			},
			credits(),
		);

		expect(result.alternativeNames).toContain("Одиссея");
		expect(result.alternativeNames).not.toContain("The Odyssey");
	});

	test("missing alternative_titles/translations/original_title yields nulls/empty", () => {
		const result = parseMovieDetails({ title: "Одиссея" }, credits());

		expect(result.originalName).toBeNull();
		expect(result.alternativeNames).toEqual([]);
	});

	test("drops RU alternative titles and translation names that are blank", () => {
		const result = parseMovieDetails(
			{
				title: "The Odyssey",
				original_title: "The Odyssey",
				alternative_titles: {
					titles: [
						{ iso_3166_1: "RU", title: "" },
						{ iso_3166_1: "RU", title: "   " },
						{ iso_3166_1: "RU", title: " Одиссей " },
					],
				},
				translations: {
					translations: [
						{ iso_639_1: "ru", iso_3166_1: "RU", data: { title: "  " } },
					],
				},
			},
			credits(),
		);

		expect(result.alternativeNames).toEqual(["Одиссей"]);
	});
});

describe("parseTvDetails names", () => {
	test("picks original name and RU alternative names, deduped and excluding main/original", () => {
		const result = parseTvDetails(
			{
				name: "Одиссея",
				original_name: "The Odyssey",
				alternative_titles: {
					results: [
						{ iso_3166_1: "RU", title: "Одиссей" },
						{ iso_3166_1: "RU", title: "одиссея" },
						{ iso_3166_1: "US", title: "Odyssey" },
					],
				},
				translations: {
					translations: [
						{
							iso_639_1: "ru",
							iso_3166_1: "RU",
							data: { name: "Одиссея Нолана" },
						},
					],
				},
			},
			credits(),
		);

		expect(result.originalName).toBe("The Odyssey");
		expect(result.alternativeNames).toEqual(["Одиссея Нолана", "Одиссей"]);
	});

	test("fetched in English: alternative names use the RU translation, not the English name", () => {
		const result = parseTvDetails(
			{
				name: "The Odyssey",
				original_name: "The Odyssey",
				alternative_titles: { results: [] },
				translations: {
					translations: [
						{
							iso_639_1: "ru",
							iso_3166_1: "RU",
							data: { name: "Одиссея" },
						},
					],
				},
			},
			credits(),
		);

		expect(result.alternativeNames).toContain("Одиссея");
		expect(result.alternativeNames).not.toContain("The Odyssey");
	});

	test("missing alternative_titles/translations/original_name yields nulls/empty", () => {
		const result = parseTvDetails({ name: "Одиссея" }, credits());

		expect(result.originalName).toBeNull();
		expect(result.alternativeNames).toEqual([]);
	});
});

describe("parseTvDetails season air years", () => {
	test("maps each season number to its air year and keeps the last air year", () => {
		const result = parseTvDetails(
			{
				name: "Офис",
				first_air_date: "2001-07-09",
				last_air_date: "2003-12-27",
				seasons: [
					{ season_number: 0, air_date: "2002-01-01" },
					{ season_number: 1, air_date: "2001-07-09" },
					{ season_number: 2, air_date: "2002-09-30" },
					{ season_number: 3, air_date: null },
					{ season_number: 4 },
				],
			},
			credits(),
		);

		expect(result.seasonAirYears).toEqual({ 0: 2002, 1: 2001, 2: 2002 });
		expect(result.lastAirYear).toBe(2003);
	});

	test("missing seasons/last_air_date -> empty map and null", () => {
		const result = parseTvDetails({ name: "Офис" }, credits());

		expect(result.seasonAirYears).toEqual({});
		expect(result.lastAirYear).toBeNull();
	});

	test("films have no season air years", () => {
		const result = parseMovieDetails({ title: "Одиссея" }, credits());

		expect(result.seasonAirYears).toEqual({});
		expect(result.lastAirYear).toBeNull();
	});
});

describe("parseSeasonList", () => {
	test("keeps seasons in order, specials last, blanks as null", () => {
		const result = parseSeasonList([
			{ season_number: 0, name: "Спецматериалы", episode_count: 9 },
			{
				season_number: 2,
				name: "Сезон 2",
				air_date: "2009-03-08",
				episode_count: 13,
				poster_path: "/s2.jpg",
			},
			{ season_number: 1, name: "Сезон 1", air_date: null, episode_count: 0 },
			{ name: "no number" },
		]);

		expect(result.map((season) => season.number)).toEqual([1, 2, 0]);
		expect(result[0]).toEqual({
			number: 1,
			name: "Сезон 1",
			poster: null,
			year: null,
			episodes: null,
		});
		expect(result[1]).toMatchObject({
			year: 2009,
			episodes: 13,
			poster: "https://image.tmdb.org/t/p/w500/s2.jpg",
		});
	});
});

describe("parseRecommendations", () => {
	const page = (ids: number[]) => ({
		results: ids.map((id) => ({ id, title: `T${id}` })),
	});

	test("ignores the looser similar list when there are enough recommendations", () => {
		const result = parseRecommendations(
			page([1, 2, 3, 4, 5, 6]),
			page([7]),
			"films",
		);
		expect(result.map((item) => item.titleId)).not.toContain("tmdb:films:7");
	});

	test("tops a short list up with similar titles, without repeats", () => {
		const result = parseRecommendations(page([1, 2]), page([2, 3]), "films");
		expect(result.map((item) => item.titleId)).toEqual([
			"tmdb:films:1",
			"tmdb:films:2",
			"tmdb:films:3",
		]);
	});
});

describe("facts and crew", () => {
	test("series creators lead the crew and carry a person id", () => {
		const result = parseTvDetails(
			{
				name: "Во все тяжкие",
				created_by: [{ id: 66633, name: "Винс Гиллиган" }],
				networks: [{ name: "AMC" }, {}],
				origin_country: ["US"],
				number_of_episodes: 62,
				first_air_date: "2008-01-20",
				tagline: "",
			},
			{ crew: [{ id: 1, name: "Писатель", job: "Writer" }] },
		);

		expect(result.crew).toEqual([
			{ id: 66633, name: "Винс Гиллиган", job: "Creator" },
			{ id: 1, name: "Писатель", job: "Writer" },
		]);
		expect(result.facts).toEqual({
			tagline: null,
			countries: ["US"],
			networks: ["AMC"],
			releaseDate: "2008-01-20",
			episodes: 62,
		});
	});

	test("a film without origin countries falls back to production countries", () => {
		const result = parseMovieDetails(
			{ title: "X", production_countries: [{ iso_3166_1: "FR" }, {}] },
			credits(),
		);
		expect(result.facts?.countries).toEqual(["FR"]);
	});

	test("the cap never drops a director in favour of producers", () => {
		const producers = Array.from({ length: 9 }, (_, index) => ({
			id: index + 1,
			name: `Продюсер ${index + 1}`,
			job: "Executive Producer",
		}));
		const crew = parseKeyCrew([
			...producers,
			{ id: 20, name: "Режиссёр", job: "Director" },
		]);
		expect(crew).toHaveLength(8);
		expect(crew[0]?.name).toBe("Режиссёр");
	});
});
