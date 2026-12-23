import { describe, expect, test } from "vitest";

import {
	ageAt,
	type Credit,
	DEFAULT_FILTERS,
	type FilmographyFilters,
	filmographyStats,
	filterFilmography,
} from "./filmography";

const credit = (name: string, overrides: Partial<Credit> = {}): Credit => ({
	titleId: name,
	kind: "films",
	name,
	character: "Someone",
	jobs: [],
	poster: null,
	year: 2000,
	rating: 7,
	voteCount: 100,
	isGuest: false,
	...overrides,
});

const names = (
	credits: Credit[],
	filters: Partial<FilmographyFilters>,
	library: string[] = [],
) =>
	filterFilmography(credits, { ...DEFAULT_FILTERS, ...filters }, (id) =>
		library.includes(id),
	).map((c) => c.name);

describe("filterFilmography", () => {
	const credits = [
		credit("hit", { voteCount: 9000, year: 1999, rating: 8.2 }),
		credit("show", { kind: "tv", voteCount: 500, year: 2010, rating: 7.5 }),
		credit("obscure", { voteCount: 2, year: 2005, rating: 10 }),
		credit("announced", { voteCount: 0, year: null, rating: null }),
		credit("talk", { kind: "tv", voteCount: 800, isGuest: true }),
		credit("directed", {
			voteCount: 50,
			year: 2013,
			rating: 6,
			character: null,
			jobs: ["Director"],
		}),
	];

	test("best known first, guest appearances hidden", () => {
		expect(names(credits, {})).toEqual([
			"hit",
			"show",
			"directed",
			"obscure",
			"announced",
		]);
		expect(names(credits, { guests: true })).toContain("talk");
	});

	test("by year; undated work is upcoming", () => {
		expect(names(credits, { sort: "new" })[0]).toBe("announced");
		expect(names(credits, { sort: "old" })).toEqual([
			"hit",
			"obscure",
			"show",
			"directed",
			"announced",
		]);
	});

	test("a perfect score from two votes does not lead the rating", () => {
		expect(names(credits, { sort: "rating" })[0]).toBe("hit");
	});

	test("by kind, role and library", () => {
		expect(names(credits, { kind: "tv" })).toEqual(["show"]);
		expect(names(credits, { role: "crew" })).toEqual(["directed"]);
		expect(names(credits, { role: "cast" })).not.toContain("directed");
		expect(names(credits, { library: true }, ["show"])).toEqual(["show"]);
	});

	test("does not reorder the source", () => {
		const before = credits.map((c) => c.name);
		names(credits, { sort: "old" });
		expect(credits.map((c) => c.name)).toEqual(before);
	});

	test("stats count own work and what is downloaded", () => {
		expect(filmographyStats(credits, (id) => id === "hit")).toEqual({
			films: 4,
			tv: 1,
			library: 1,
			guests: 1,
			hasBothRoles: true,
		});
	});
});

describe("ageAt", () => {
	test("counts full years", () => {
		expect(ageAt("1964-09-02", "2026-09-01")).toBe(61);
		expect(ageAt("1964-09-02", "2026-09-02")).toBe(62);
		expect(ageAt("1964", "2026-09-02")).toBeNull();
	});
});
