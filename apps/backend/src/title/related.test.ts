import { describe, expect, test } from "bun:test";

import {
	createRelatedTitles,
	parseCollection,
	pickKeyPeople,
	rankSharedTitles,
	type TmdbPersonWorks,
} from "./related";

const film = (id: number, votes: number, extra: object = {}) => ({
	id,
	media_type: "movie",
	title: `Film ${id}`,
	release_date: "2000-01-01",
	vote_count: votes,
	character: "Someone",
	...extra,
});

const person = (id: number) => ({
	id,
	name: `P${id}`,
	role: "actor" as const,
	profileUrl: null,
});

describe("parseCollection", () => {
	test("orders parts by release, undated last", () => {
		const result = parseCollection({
			name: "Матрица (Коллекция)",
			parts: [
				{ id: 3, title: "C", release_date: "" },
				{ id: 2, title: "B", release_date: "2003-05-15" },
				{ id: 1, title: "A", release_date: "1999-03-31" },
			],
		});
		expect(result?.parts.map((part) => part.titleId)).toEqual([
			"tmdb:films:1",
			"tmdb:films:2",
			"tmdb:films:3",
		]);
	});

	test("a collection of one film is no franchise", () => {
		expect(parseCollection({ parts: [{ id: 1, title: "A" }] })).toBeNull();
		expect(parseCollection(null)).toBeNull();
	});
});

describe("pickKeyPeople", () => {
	test("film: directors first, then leads, each person once", () => {
		const people = pickKeyPeople({
			credits: {
				crew: [
					{ id: 9, name: "Editor", job: "Editor" },
					{ id: 1, name: "Star", job: "Director" },
				],
				cast: [
					{ id: 1, name: "Star" },
					{ id: 2, name: "A" },
					{ id: 3, name: "B" },
					{ id: 4, name: "C" },
					{ id: 5, name: "D" },
					{ id: 6, name: "E" },
				],
			},
		});
		expect(people.map(({ id, role }) => [id, role])).toEqual([
			[1, "director"],
			[2, "actor"],
			[3, "actor"],
			[4, "actor"],
			[5, "actor"],
		]);
	});

	test("series: creators stand in for episode directors", () => {
		const people = pickKeyPeople({
			created_by: [{ id: 7, name: "Creator" }],
			credits: { crew: [{ id: 8, name: "Dir", job: "Director" }] },
		});
		expect(people.map(({ id, role }) => [id, role])).toEqual([[7, "creator"]]);
	});
});

describe("rankSharedTitles", () => {
	const rank = (
		works: Record<number, TmdbPersonWorks>,
		excluded: string[] = [],
	) =>
		rankSharedTitles(
			Object.keys(works).map((id) => person(Number(id))),
			new Map(Object.entries(works).map(([id, w]) => [Number(id), w])),
			new Set(excluded),
		);

	test("works with several of the people lead, then everyone gets a turn", () => {
		const result = rank({
			1: { cast: [film(10, 9000), film(11, 8000), film(12, 100)] },
			2: { cast: [film(12, 100), film(20, 50)] },
		});
		expect(result.map((item) => [item.titleId, item.personIds])).toEqual([
			["tmdb:films:12", [1, 2]],
			["tmdb:films:10", [1]],
			["tmdb:films:20", [2]],
			["tmdb:films:11", [1]],
		]);
	});

	test("leaves out the franchise, guest appearances and unseen shorts", () => {
		const result = rank(
			{
				1: {
					cast: [
						film(1, 900),
						film(2, 900, { character: "Self" }),
						film(3, 900, { genre_ids: [10767] }),
						film(4, 2),
						film(5, 900, { genre_ids: [99] }),
						film(6, 900),
					],
					crew: [
						film(7, 900, { character: undefined, job: "Thanks" }),
						film(8, 800, { character: undefined, job: "Director" }),
					],
				},
			},
			["tmdb:films:1"],
		);
		expect(result.map((item) => item.titleId)).toEqual([
			"tmdb:films:6",
			"tmdb:films:8",
		]);
	});

	test("is capped", () => {
		const cast = Array.from({ length: 60 }, (_, i) => film(i + 1, 1000 - i));
		expect(rank({ 1: { cast } })).toHaveLength(18);
	});
});

describe("createRelatedTitles", () => {
	const deps = (responses: Record<string, unknown>, isConfigured = true) => ({
		isConfigured: async () => isConfigured,
		fetchJson: async <T>(path: string) =>
			(responses[path.split("?")[0] ?? ""] ?? null) as T | null,
	});
	const input = { kind: "films" as const, tmdbId: 1, language: "ru-RU" };

	test("joins the franchise with the people's other work", async () => {
		const outcome = await createRelatedTitles(
			deps({
				"/movie/1": {
					belongs_to_collection: { id: 5, name: "C" },
					credits: {
						cast: [
							{ id: 2, name: "A" },
							{ id: 3, name: "Unknown" },
						],
					},
				},
				"/collection/5": {
					name: "C",
					parts: [film(1, 1), film(99, 1)],
				},
				"/person/2/combined_credits": {
					cast: [film(1, 900), film(99, 900), film(10, 900)],
				},
			}),
		).get(input);

		expect(outcome.status).toBe("ok");
		if (outcome.status !== "ok") return;
		expect(outcome.data.collection?.parts).toHaveLength(2);
		// The person whose works did not load has nothing to connect to.
		expect(outcome.data.people.map((p) => p.id)).toEqual([2]);
		expect(outcome.data.shared.map((item) => item.titleId)).toEqual([
			"tmdb:films:10",
		]);
	});

	test("reports TMDB being unset or down", async () => {
		expect(await createRelatedTitles(deps({}, false)).get(input)).toEqual({
			status: "unavailable",
		});
		expect(await createRelatedTitles(deps({})).get(input)).toEqual({
			status: "error",
		});
	});
});
