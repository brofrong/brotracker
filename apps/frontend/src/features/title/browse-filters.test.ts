import { describe, expect, it } from "vitest";

import {
	browseSearchSchema,
	discoverInput,
	genresFor,
	hasActiveFilters,
	searchInput,
	withKind,
	withQuery,
	yearRange,
	yearsFor,
} from "./browse-filters";

describe("browseSearchSchema", () => {
	it("reads a full filter set from the URL", () => {
		const search = {
			kind: "films",
			genre: "scifi",
			year: "2010s",
			sort: "rating",
		};
		expect(browseSearchSchema.parse(search)).toEqual(search);
		// The router parses `?year=2024` and `?q=1917` as numbers.
		expect(browseSearchSchema.parse({ year: 2024, q: 1917 })).toEqual({
			year: 2024,
			q: "1917",
		});
	});

	it("ignores values it doesn't know instead of failing the page", () => {
		expect(
			browseSearchSchema.parse({
				kind: "cartoon",
				genre: "x",
				year: "2015s",
				sort: 1,
			}),
		).toEqual({});
	});
});

describe("yearRange", () => {
	it("turns a year or a decade into an inclusive range", () => {
		expect(yearRange(2024)).toEqual({ from: 2024, to: 2024 });
		expect(yearRange("1990s")).toEqual({ from: 1990, to: 1999 });
		expect(yearRange(undefined)).toBeUndefined();
	});
});

describe("yearsFor", () => {
	it("lists decades and years, newest first", () => {
		const { decades, years } = yearsFor(2026);
		expect(decades.slice(0, 2)).toEqual(["2020s", "2010s"]);
		expect(years[0]).toBe(2026);
		expect(years.at(-1)).toBe(1950);
	});
});

describe("genresFor / withKind", () => {
	it("series have no horror, both and films do", () => {
		expect(genresFor("tv")).not.toContain("horror");
		expect(genresFor("films")).toContain("horror");
		expect(genresFor(undefined)).toContain("horror");
	});

	it("drops a genre the new kind doesn't have", () => {
		expect(withKind({ genre: "horror", sort: "rating" }, "tv")).toEqual({
			kind: "tv",
			genre: undefined,
			sort: "rating",
		});
		expect(withKind({ genre: "drama" }, "tv").genre).toBe("drama");
	});
});

describe("withQuery", () => {
	it("keeps only what TMDB text search can filter by", () => {
		expect(
			withQuery(
				{ kind: "tv", genre: "drama", sort: "rating", year: "2010s" },
				" Andor ",
			),
		).toEqual({ q: "Andor", kind: "tv" });
		expect(withQuery({ year: 2022 }, "Andor")).toEqual({
			q: "Andor",
			year: 2022,
		});
	});

	it("an empty query returns to browsing with the same kind and year", () => {
		expect(withQuery({ q: "Andor", kind: "tv", year: 2022 }, " ")).toEqual({
			kind: "tv",
			year: 2022,
		});
	});
});

describe("requests", () => {
	it("text search sends the kind and a single year", () => {
		expect(searchInput({ q: " Dune ", kind: "films", year: 2021 })).toEqual({
			query: "Dune",
			kind: "films",
			year: 2021,
		});
		// A decade typed into the URL by hand can't be sent to text search.
		expect(searchInput({ q: "Dune", year: "2020s" })).toEqual({
			query: "Dune",
			kind: undefined,
			year: undefined,
		});
		expect(searchInput({})).toBeNull();
	});

	it("browsing sends the filters", () => {
		expect(discoverInput({ genre: "drama", year: "2010s" })).toEqual({
			kind: undefined,
			genre: "drama",
			years: { from: 2010, to: 2019 },
			sort: undefined,
		});
	});
});

describe("hasActiveFilters", () => {
	it("a query alone is not a filter", () => {
		expect(hasActiveFilters({ q: "Dune" })).toBe(false);
		expect(hasActiveFilters({ year: 2021 })).toBe(true);
		expect(hasActiveFilters({ sort: "rating" })).toBe(true);
	});
});
