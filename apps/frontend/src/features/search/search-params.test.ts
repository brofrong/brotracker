import { describe, expect, it } from "vitest";

import { modeOf, searchFor, searchParamsSchema } from "./search-params";

describe("search params", () => {
	it("opens old links as a search for films and series", () => {
		const params = searchParamsSchema.parse({ search: "Дюна" });
		expect(params).toEqual({ search: "Дюна" });
		expect(modeOf(params)).toBe("titles");
	});

	it("takes a query that looks like a number", () => {
		expect(searchParamsSchema.parse({ search: 1917 }).search).toBe("1917");
	});

	it("drops values it doesn't know", () => {
		expect(
			searchParamsSchema.parse({
				search: "x",
				mode: "local",
				sort: "name",
				quality: "8K",
			}),
		).toEqual({ search: "x" });
	});

	it("keeps only what differs from the default, without old filters", () => {
		expect(searchFor("titles", " Дюна ")).toEqual({ search: "Дюна" });
		expect(searchFor("any", "photoshop")).toEqual({
			search: "photoshop",
			mode: "any",
		});
		expect(searchFor("any", " ")).toEqual({ mode: "any" });
	});
});
