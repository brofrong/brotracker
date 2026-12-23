import { describe, expect, test } from "vitest";

import {
	buildClusters,
	type RelatedData,
	type RelatedItem,
	windowAround,
} from "./related-model";

const item = (id: number, year: number | null = 2000): RelatedItem => ({
	titleId: `tmdb:films:${id}`,
	kind: "films",
	name: `Film ${id}`,
	poster: null,
	year,
	rating: null,
});
const items = (from: number, count: number) =>
	Array.from({ length: count }, (_, i) => item(from + i));
const person = (id: number) => ({
	id,
	name: `P${id}`,
	role: "actor" as const,
	profileUrl: null,
});
const related = (overrides: Partial<RelatedData> = {}): RelatedData => ({
	collection: null,
	people: [],
	shared: [],
	...overrides,
});
const build = (overrides: Partial<Parameters<typeof buildClusters>[0]> = {}) =>
	buildClusters({
		titleId: "tmdb:films:1",
		related: null,
		seasons: [],
		recommendations: [],
		counts: {},
		...overrides,
	});

describe("windowAround", () => {
	const list = [1, 2, 3, 4, 5, 6, 7];
	test.each([
		[-1, [1, 2, 3, 4]],
		[0, [1, 2, 3, 4]],
		[3, [2, 3, 4, 5]],
		[6, [4, 5, 6, 7]],
	])("focus %i", (focus, expected) => {
		expect(windowAround(list, focus, 4)).toEqual(expected);
	});

	test("shorter lists stay whole", () => {
		expect(windowAround([1, 2], 1, 4)).toEqual([1, 2]);
	});
});

describe("buildClusters", () => {
	test("nothing related, no clusters", () => {
		expect(build()).toEqual([]);
	});

	test("a long franchise opens around the current film and expands", () => {
		const collection = { name: "Bond", parts: items(1, 26) };
		const input = {
			titleId: "tmdb:films:20",
			related: related({ collection }),
		};

		const [cluster] = build(input);
		expect(cluster?.works.map((w) => w.type === "title" && w.part)).toEqual([
			18, 19, 20, 21,
		]);
		expect(cluster).toMatchObject({
			hiddenCount: 22,
			hasMore: true,
			isExpanded: false,
		});

		const [expanded] = build({ ...input, counts: { franchise: 26 } });
		expect(expanded).toMatchObject({
			hiddenCount: 0,
			hasMore: true,
			isExpanded: true,
		});
	});

	test("shared work is grouped by person and only linked people are hubs", () => {
		const [cluster] = build({
			related: related({
				people: [person(1), person(2), person(3)],
				shared: [
					{ ...item(12), personIds: [2] },
					{ ...item(11), personIds: [1, 2] },
					{ ...item(10), personIds: [1] },
				],
			}),
		});
		expect(cluster?.hubs).toEqual(["person:1", "person:2"]);
		expect(cluster?.items).toEqual([
			{ id: "people:tmdb:films:10", hubIds: ["person:1"] },
			{ id: "people:tmdb:films:11", hubIds: ["person:1", "person:2"] },
			{ id: "people:tmdb:films:12", hubIds: ["person:2"] },
		]);
	});

	test("recommendations skip what is already on the graph", () => {
		const clusters = build({
			related: related({
				collection: { name: "C", parts: [item(1), item(2)] },
				people: [person(1)],
				shared: [{ ...item(3), personIds: [1] }],
			}),
			recommendations: [item(2), item(3), item(5, 2010), item(4, 1990)],
		});
		const cluster = clusters.find((c) => c.id === "recommendations");
		expect(cluster?.side).toBe("left");
		expect(cluster?.works.map((w) => w.id)).toEqual([
			"recommendations:tmdb:films:4",
			"recommendations:tmdb:films:5",
		]);
	});

	test("specials are not a season of the graph", () => {
		const season = (number: number) => ({
			number,
			name: `S${number}`,
			poster: null,
			year: null,
			episodes: null,
		});
		const [cluster] = build({ seasons: [season(1), season(2), season(0)] });
		expect(cluster?.works.map((w) => w.id)).toEqual(["season:1", "season:2"]);
	});
});
