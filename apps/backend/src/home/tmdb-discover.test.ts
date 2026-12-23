import { describe, expect, test } from "bun:test";

import {
	createDiscover,
	type DiscoverDeps,
	type DiscoverResult,
	FEED_IDS,
} from "./tmdb-discover";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const credentials = { apiKey: "test-key", proxyUrl: null };

type Row = Record<string, unknown>;

function movie(id: number, extra: Row = {}): Row {
	return {
		id,
		title: `Film ${id}`,
		overview: `About ${id}`,
		poster_path: `/p${id}.jpg`,
		backdrop_path: `/b${id}.jpg`,
		release_date: "2026-12-16",
		vote_average: 7.46,
		genre_ids: [18],
		...extra,
	};
}

function series(id: number, extra: Row = {}): Row {
	const { title: _title, release_date: _date, ...rest } = movie(id);
	return {
		...rest,
		name: `Series ${id}`,
		first_air_date: "2026-12-01",
		...extra,
	};
}

/** Fake TMDB: `answers` maps a path prefix to rows, or to an HTTP status. */
function fakeTmdb(answers: Record<string, Row[] | number> = {}) {
	const urls: URL[] = [];
	const fetchJson: DiscoverDeps["fetchJson"] = async (raw) => {
		const url = new URL(raw);
		urls.push(url);
		const path = url.pathname.replace("/3", "");
		if (path.startsWith("/genre/")) {
			return Response.json({ genres: [{ id: 18, name: "драма" }] });
		}
		const answer = answers[path] ?? [];
		return typeof answer === "number"
			? new Response("nope", { status: answer })
			: Response.json({ results: answer });
	};
	return { urls, fetchJson };
}

function setup(
	answers: Record<string, Row[] | number> = {},
	extra: Partial<DiscoverDeps> = {},
) {
	const tmdb = fakeTmdb(answers);
	const discover = createDiscover({
		resolveCredentials: async () => credentials,
		fetchJson: tmdb.fetchJson,
		now: () => NOW,
		...extra,
	});
	return { discover, urls: tmdb.urls };
}

function assertOk(
	result: DiscoverResult,
): asserts result is Extract<DiscoverResult, { status: "ok" }> {
	expect(result.status).toBe("ok");
}

describe("createDiscover", () => {
	test("is unavailable without a TMDB key and never calls TMDB", async () => {
		const { discover, urls } = setup(
			{},
			{ resolveCredentials: async () => undefined },
		);
		expect(await discover("ru-RU")).toEqual({ status: "unavailable" });
		expect(urls).toHaveLength(0);
	});

	test("maps trending rows of both kinds and skips people", async () => {
		const { discover } = setup({
			"/trending/all/day": [
				movie(1, { media_type: "movie" }),
				series(2, { media_type: "tv" }),
				{ id: 3, media_type: "person", name: "Someone" },
			],
		});
		const result = await discover("ru-RU");
		assertOk(result);
		expect(result.feeds.trendingDay).toEqual({
			status: "ok",
			items: [
				{
					titleId: "tmdb:films:1",
					name: "Film 1",
					poster: "https://image.tmdb.org/t/p/w342/p1.jpg",
					year: 2026,
					kind: "films",
					rating: 7.5,
					releaseDate: "2026-12-16",
				},
				{
					titleId: "tmdb:tv:2",
					name: "Series 2",
					poster: "https://image.tmdb.org/t/p/w342/p2.jpg",
					year: 2026,
					kind: "tv",
					rating: 7.5,
					releaseDate: "2026-12-01",
				},
			],
		});
	});

	test("gives kindless discover rows the kind of their list", async () => {
		const { discover } = setup({
			"/discover/movie": [movie(1)],
			"/discover/tv": [series(2)],
		});
		const result = await discover("ru-RU");
		assertOk(result);
		const idOf = (feed: (typeof FEED_IDS)[number]) => {
			const envelope = result.feeds[feed];
			return envelope.status === "ok" ? envelope.items[0]?.titleId : null;
		};
		expect(idOf("filmsCinema")).toBe("tmdb:films:1");
		expect(idOf("filmsDigital")).toBe("tmdb:films:1");
		expect(idOf("filmsSoon")).toBe("tmdb:films:1");
		expect(idOf("seriesNew")).toBe("tmdb:tv:2");
		expect(idOf("seriesOnAir")).toBe("tmdb:tv:2");
		expect(idOf("seriesSoon")).toBe("tmdb:tv:2");
	});

	test("one failed list leaves the others alone", async () => {
		const { discover } = setup({
			"/trending/all/day": [movie(1, { media_type: "movie" })],
			"/trending/all/week": 500,
		});
		const result = await discover("ru-RU");
		assertOk(result);
		expect(result.feeds.trendingWeek).toEqual({ status: "error" });
		expect(result.feeds.trendingDay.status).toBe("ok");
		expect(result.feeds.filmsCinema).toEqual({ status: "empty" });
	});

	test("a list that hangs is given up on", async () => {
		const tmdb = fakeTmdb({ "/trending/all/day": [] });
		const { discover } = setup(
			{},
			{
				timeoutMs: 5,
				fetchJson: (url, proxy) =>
					url.includes("/trending/all/week")
						? new Promise<Response>(() => undefined)
						: tmdb.fetchJson!(url, proxy),
			},
		);
		const result = await discover("ru-RU");
		assertOk(result);
		expect(result.feeds.trendingWeek).toEqual({ status: "error" });
		expect(result.feeds.trendingDay).toEqual({ status: "empty" });
	});

	test("asks TMDB in the given language and caches per language", async () => {
		const { discover, urls } = setup({
			"/trending/all/day": [movie(1, { media_type: "movie" })],
		});
		await discover("ru-RU");
		const perLoad = urls.length;
		expect(
			urls.every((url) => url.searchParams.get("language") === "ru-RU"),
		).toBe(true);

		await discover("ru-RU");
		expect(urls).toHaveLength(perLoad);

		await discover("en-US");
		expect(urls).toHaveLength(perLoad * 2);
	});

	test("the coming-soon lists start tomorrow and read as a calendar", async () => {
		const { discover, urls } = setup({
			"/discover/movie": [
				movie(1, { release_date: "2027-04-28" }),
				movie(2, { release_date: "2027-01-13" }),
			],
		});
		const result = await discover("ru-RU");
		assertOk(result);
		expect(
			urls.some(
				(url) =>
					url.searchParams.get("primary_release_date.gte") === "2026-12-24",
			),
		).toBe(true);
		const soon = result.feeds.filmsSoon;
		expect(soon.status === "ok" && soon.items.map((i) => i.titleId)).toEqual([
			"tmdb:films:2",
			"tmdb:films:1",
		]);
	});

	test("trending keeps TMDB's order even for untranslated titles", async () => {
		const { discover } = setup({
			"/trending/all/day": [
				movie(1, { media_type: "movie", overview: "" }),
				movie(2, { media_type: "movie" }),
			],
		});
		const result = await discover("ru-RU");
		assertOk(result);
		const day = result.feeds.trendingDay;
		expect(day.status === "ok" && day.items.map((i) => i.titleId)).toEqual([
			"tmdb:films:1",
			"tmdb:films:2",
		]);
	});

	test("translated rows come first and rows without a poster are dropped", async () => {
		const { discover } = setup({
			"/discover/tv": [
				series(1, { overview: "" }),
				series(2),
				series(3, { poster_path: null }),
			],
		});
		const result = await discover("ru-RU");
		assertOk(result);
		const fresh = result.feeds.seriesNew;
		expect(fresh.status === "ok" && fresh.items.map((i) => i.titleId)).toEqual([
			"tmdb:tv:2",
			"tmdb:tv:1",
		]);
	});

	test("untranslated rows are left out when there are enough translated ones", async () => {
		const { discover } = setup({
			"/discover/tv": [
				series(99, { overview: "" }),
				...Array.from({ length: 10 }, (_, index) => series(index + 1)),
			],
		});
		const result = await discover("ru-RU");
		assertOk(result);
		const fresh = result.feeds.seriesNew;
		expect(fresh.status === "ok" && fresh.items).toHaveLength(10);
	});

	test("the spotlight takes trending titles that have a backdrop and a description", async () => {
		const { discover } = setup({
			"/trending/all/day": [
				movie(1, { media_type: "movie", overview: "" }),
				movie(2, { media_type: "movie", backdrop_path: null }),
				movie(3, { media_type: "movie" }),
			],
		});
		const result = await discover("ru-RU");
		assertOk(result);
		expect(result.spotlight).toEqual([
			{
				titleId: "tmdb:films:3",
				name: "Film 3",
				poster: "https://image.tmdb.org/t/p/w342/p3.jpg",
				year: 2026,
				kind: "films",
				rating: 7.5,
				releaseDate: "2026-12-16",
				place: 3,
				backdrop: "https://image.tmdb.org/t/p/w1280/b3.jpg",
				overview: "About 3",
				genres: ["драма"],
			},
		]);
	});

	test("the spotlight falls back to the week when today's list failed", async () => {
		const { discover } = setup({
			"/trending/all/day": 500,
			"/trending/all/week": [movie(9, { media_type: "movie" })],
		});
		const result = await discover("ru-RU");
		assertOk(result);
		expect(result.spotlight.map((item) => item.titleId)).toEqual([
			"tmdb:films:9",
		]);
	});
});
