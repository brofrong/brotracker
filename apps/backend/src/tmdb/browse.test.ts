import { describe, expect, test } from "bun:test";

import {
	createTmdbBrowse,
	mapBrowseItem,
	mapSuggestItem,
	type TmdbBrowseItem,
} from "./browse";

describe("mapBrowseItem", () => {
	test("maps movie row to films title card", () => {
		expect(
			mapBrowseItem({
				id: 42,
				media_type: "movie",
				title: "Dune",
				poster_path: "/dune.jpg",
				release_date: "2021-10-22",
				vote_average: 8.36,
			}),
		).toEqual({
			titleId: "tmdb:films:42",
			name: "Dune",
			poster: "https://image.tmdb.org/t/p/w342/dune.jpg",
			year: 2021,
			kind: "films",
			rating: 8.4,
		});
	});

	test("maps tv row to tv title card", () => {
		expect(
			mapBrowseItem({
				id: 1399,
				media_type: "tv",
				name: "Game of Thrones",
				poster_path: null,
				first_air_date: "2011-04-17",
				vote_average: 8.4,
			}),
		).toEqual({
			titleId: "tmdb:tv:1399",
			name: "Game of Thrones",
			poster: null,
			year: 2011,
			kind: "tv",
			rating: 8.4,
		});
	});

	test("treats zero or missing vote average as no rating", () => {
		expect(
			mapBrowseItem({
				id: 7,
				media_type: "movie",
				title: "Unknown",
				vote_average: 0,
			})?.rating,
		).toBeNull();
		expect(
			mapBrowseItem({
				id: 8,
				media_type: "movie",
				title: "Unknown 2",
			})?.rating,
		).toBeNull();
	});

	test("skips non movie/tv media types", () => {
		expect(
			mapBrowseItem({
				id: 1,
				media_type: "person",
				name: "Someone",
			}),
		).toBeNull();
	});
});

describe("createTmdbBrowse", () => {
	const credentials = { apiKey: "test-key", proxyUrl: null as string | null };

	test("returns unavailable when credentials are missing", async () => {
		const browse = createTmdbBrowse({
			resolveCredentials: async () => undefined,
			fetchJson: async () => {
				throw new Error("should not fetch");
			},
		});

		await expect(browse.fetchTrending(1, "ru-RU")).resolves.toEqual({
			status: "unavailable",
		});
		await expect(browse.searchMulti("Dune", 1, "ru-RU")).resolves.toEqual({
			status: "unavailable",
		});
	});

	test("fetchTrending passes page and returns totalPages", async () => {
		const urls: string[] = [];
		const browse = createTmdbBrowse({
			resolveCredentials: async () => credentials,
			fetchJson: async (url) => {
				urls.push(url);
				return new Response(
					JSON.stringify({
						page: 2,
						total_pages: 5,
						results: [
							{
								id: 1,
								media_type: "movie",
								title: "Film",
								poster_path: null,
								vote_average: 7,
							} satisfies TmdbBrowseItem,
							{
								id: 2,
								media_type: "person",
								name: "Actor",
							} satisfies TmdbBrowseItem,
						],
					}),
					{ status: 200 },
				);
			},
		});

		const outcome = await browse.fetchTrending(2, "en-US");
		expect(urls[0]).toContain("/trending/all/day?");
		expect(urls[0]).toContain("page=2");
		expect(urls[0]).toContain("api_key=test-key");
		expect(urls[0]).toContain("language=en-US");
		expect(outcome).toEqual({
			status: "ok",
			data: {
				page: 2,
				totalPages: 5,
				items: [
					{
						titleId: "tmdb:films:1",
						name: "Film",
						poster: null,
						year: null,
						kind: "films",
						rating: 7,
					},
				],
			},
		});
	});

	test("searchMulti passes query and page, filters non movie/tv", async () => {
		const urls: string[] = [];
		const browse = createTmdbBrowse({
			resolveCredentials: async () => credentials,
			fetchJson: async (url) => {
				urls.push(url);
				return new Response(
					JSON.stringify({
						page: 1,
						total_pages: 3,
						results: [
							{
								id: 10,
								media_type: "tv",
								name: "Andor",
								first_air_date: "2022-09-21",
								poster_path: "/a.jpg",
								vote_average: 8.2,
							},
							{
								id: 99,
								media_type: "person",
								name: "Someone",
							},
						],
					}),
					{ status: 200 },
				);
			},
		});

		const outcome = await browse.searchMulti("Andor", 1, "ru-RU");
		expect(urls[0]).toContain("/search/multi?");
		expect(urls[0]).toContain("query=Andor");
		expect(urls[0]).toContain("page=1");
		expect(urls[0]).toContain("language=ru-RU");
		expect(outcome).toEqual({
			status: "ok",
			data: {
				page: 1,
				totalPages: 3,
				items: [
					{
						titleId: "tmdb:tv:10",
						name: "Andor",
						poster: "https://image.tmdb.org/t/p/w342/a.jpg",
						year: 2022,
						kind: "tv",
						rating: 8.2,
					},
				],
			},
		});
	});

	test("returns error when TMDB responds non-ok", async () => {
		const browse = createTmdbBrowse({
			resolveCredentials: async () => credentials,
			fetchJson: async () => new Response("nope", { status: 500 }),
		});

		await expect(browse.fetchTrending(1, "ru-RU")).resolves.toEqual({
			status: "error",
		});
	});
});

describe("mapSuggestItem", () => {
	test("keeps the original name and uses the small poster", () => {
		expect(
			mapSuggestItem({
				id: 42,
				media_type: "movie",
				title: "Дюна",
				original_title: "Dune",
				poster_path: "/dune.jpg",
				release_date: "2021-10-22",
				vote_average: 7.8,
			}),
		).toEqual({
			titleId: "tmdb:films:42",
			name: "Дюна",
			originalName: "Dune",
			poster: "https://image.tmdb.org/t/p/w92/dune.jpg",
			year: 2021,
			kind: "films",
			rating: 7.8,
		});
	});

	test("drops an original name that repeats the name", () => {
		expect(
			mapSuggestItem({
				id: 1,
				media_type: "tv",
				name: "Andor",
				original_name: " andor ",
			})?.originalName,
		).toBeNull();
	});

	test("skips people", () => {
		expect(
			mapSuggestItem({ id: 1, media_type: "person", name: "Someone" }),
		).toBeNull();
	});
});

describe("createTmdbBrowse: suggest, filtered search, discover", () => {
	type Page = { total_pages?: number; results: TmdbBrowseItem[] };

	/** Answers by TMDB path; records every requested URL. */
	function browseWith(pages: Record<string, Page | number>) {
		const urls: URL[] = [];
		const browse = createTmdbBrowse({
			resolveCredentials: async () => ({ apiKey: "k", proxyUrl: null }),
			now: () => new Date("2026-12-23T10:00:00Z"),
			fetchJson: async (raw) => {
				const url = new URL(raw);
				urls.push(url);
				const page = pages[url.pathname.replace("/3", "")];
				if (page === undefined) {
					throw new Error(`unexpected ${url.pathname}`);
				}
				return typeof page === "number"
					? new Response("nope", { status: page })
					: new Response(
							JSON.stringify({
								page: Number(url.searchParams.get("page")),
								...page,
							}),
						);
			},
		});
		return { browse, urls };
	}

	const film = (id: number): TmdbBrowseItem => ({ id, title: `Film ${id}` });
	const show = (id: number): TmdbBrowseItem => ({ id, name: `Show ${id}` });

	test("suggest returns at most `limit` titles without people", async () => {
		const { browse, urls } = browseWith({
			"/search/multi": {
				results: [
					{ id: 5, media_type: "person", name: "Actor" },
					{ ...film(1), media_type: "movie" },
					{ ...show(2), media_type: "tv" },
					{ ...film(3), media_type: "movie" },
				],
			},
		});
		const outcome = await browse.suggest("du", 2, "ru-RU");
		expect(urls[0]?.searchParams.get("query")).toBe("du");
		expect(
			outcome.status === "ok" && outcome.data.map((item) => item.titleId),
		).toEqual(["tmdb:films:1", "tmdb:tv:2"]);
	});

	test("search with a kind and a year asks that kind's endpoint", async () => {
		const { browse, urls } = browseWith({
			"/search/tv": { total_pages: 2, results: [show(7)] },
		});
		const outcome = await browse.search(
			{ query: "Andor", kind: "tv", year: 2022 },
			1,
			"ru-RU",
		);
		expect(urls).toHaveLength(1);
		expect(urls[0]?.searchParams.get("first_air_date_year")).toBe("2022");
		expect(outcome).toMatchObject({
			status: "ok",
			data: { totalPages: 2, items: [{ titleId: "tmdb:tv:7" }] },
		});
	});

	test("search with only a year interleaves films and series", async () => {
		const { browse, urls } = browseWith({
			"/search/movie": { total_pages: 1, results: [film(1), film(2)] },
			"/search/tv": { total_pages: 3, results: [show(1)] },
		});
		const outcome = await browse.search(
			{ query: "Dune", year: 2021 },
			1,
			"ru-RU",
		);
		expect(
			urls
				.find((url) => url.pathname.endsWith("/movie"))
				?.searchParams.get("primary_release_year"),
		).toBe("2021");
		expect(outcome).toMatchObject({
			status: "ok",
			data: {
				totalPages: 3,
				items: [
					{ titleId: "tmdb:films:1" },
					{ titleId: "tmdb:tv:1" },
					{ titleId: "tmdb:films:2" },
				],
			},
		});
	});

	test("discover without filters is the trending list", async () => {
		const { browse } = browseWith({
			"/trending/all/day": {
				results: [{ ...film(1), media_type: "movie" }],
			},
			"/trending/tv/day": { results: [show(2)] },
		});
		expect(await browse.discover({}, 1, "ru-RU")).toMatchObject({
			data: { items: [{ titleId: "tmdb:films:1" }] },
		});
		expect(await browse.discover({ kind: "tv" }, 1, "ru-RU")).toMatchObject({
			data: { items: [{ titleId: "tmdb:tv:2" }] },
		});
	});

	test("discover maps the genre per kind and the decade to dates", async () => {
		const { browse, urls } = browseWith({
			"/discover/movie": { results: [film(1)] },
			"/discover/tv": { results: [show(2)] },
		});
		await browse.discover(
			{ genre: "scifi", years: { from: 2010, to: 2019 } },
			1,
			"ru-RU",
		);
		const byPath = (path: string) =>
			urls.find((url) => url.pathname.endsWith(path))?.searchParams;
		expect(byPath("/discover/movie")?.get("with_genres")).toBe("878");
		expect(byPath("/discover/tv")?.get("with_genres")).toBe("10765");
		expect(byPath("/discover/movie")?.get("primary_release_date.gte")).toBe(
			"2010-01-01",
		);
		expect(byPath("/discover/tv")?.get("first_air_date.lte")).toBe(
			"2019-12-31",
		);
		expect(byPath("/discover/tv")?.get("sort_by")).toBe("popularity.desc");
	});

	test("discover asks films only for a genre series don't have", async () => {
		const { browse, urls } = browseWith({
			"/discover/movie": { results: [film(1)] },
		});
		await browse.discover({ genre: "horror" }, 1, "ru-RU");
		expect(urls).toHaveLength(1);
		expect(
			await browse.discover({ genre: "horror", kind: "tv" }, 1, "ru-RU"),
		).toEqual({ status: "ok", data: { items: [], page: 1, totalPages: 1 } });
	});

	test("newest hides unreleased titles, rating needs enough votes", async () => {
		const { browse, urls } = browseWith({
			"/discover/movie": { results: [film(1)] },
		});
		await browse.discover({ kind: "films", sort: "newest" }, 1, "ru-RU");
		expect(urls[0]?.searchParams.get("sort_by")).toBe(
			"primary_release_date.desc",
		);
		expect(urls[0]?.searchParams.get("primary_release_date.lte")).toBe(
			"2026-12-23",
		);
		await browse.discover({ kind: "films", sort: "rating" }, 1, "ru-RU");
		expect(urls[1]?.searchParams.get("sort_by")).toBe("vote_average.desc");
		expect(Number(urls[1]?.searchParams.get("vote_count.gte"))).toBeGreaterThan(
			100,
		);
	});

	test("one failed half still shows the other; both failed is an error", async () => {
		const half = browseWith({
			"/discover/movie": 500,
			"/discover/tv": { results: [show(2)] },
		});
		expect(
			await half.browse.discover({ genre: "drama" }, 1, "ru-RU"),
		).toMatchObject({ status: "ok", data: { items: [{ kind: "tv" }] } });

		const none = browseWith({ "/discover/movie": 500, "/discover/tv": 500 });
		expect(await none.browse.discover({ genre: "drama" }, 1, "ru-RU")).toEqual({
			status: "error",
		});
	});

	test("skips a kind that has no such page and caps the page count", async () => {
		const { browse } = browseWith({
			"/discover/movie": { total_pages: 9000, results: [film(1)] },
			"/discover/tv": { total_pages: 1, results: [] },
		});
		expect(await browse.discover({ genre: "drama" }, 2, "ru-RU")).toMatchObject(
			{ status: "ok", data: { totalPages: 500 } },
		);
	});
});
