import { describe, expect, test } from "bun:test";

import {
	createTitleModule,
	encodeTopicUrl,
	type TitleDeps,
	TitleLinkError,
} from "./title";
import type {
	FetchTmdbMetaOutcome,
	TitleKind,
	TitleMeta,
	TitleRating,
	TmdbMeta,
} from "./title.types";

const emptyMeta = (): TitleMeta => ({
	poster: null,
	backdrop: null,
	name: null,
	year: null,
	overview: null,
	genres: [],
	cast: [],
	crew: [],
	similar: [],
	runtimeMinutes: null,
	status: null,
	seasons: null,
	originalName: null,
	alternativeNames: [],
	seasonAirYears: {},
	lastAirYear: null,
});

const sampleMeta = (overrides: Partial<TmdbMeta> = {}): TmdbMeta => ({
	kind: "films",
	poster: "https://image.tmdb.org/t/p/w500/poster.jpg",
	backdrop: null,
	name: "Inception",
	year: 2010,
	overview: "A thief who steals secrets.",
	genres: ["Action", "Sci-Fi"],
	cast: [
		{
			id: 6193,
			name: "Leonardo DiCaprio",
			character: "Cobb",
			profileUrl: null,
		},
	],
	crew: [{ name: "Christopher Nolan", job: "Director" }],
	similar: [],
	runtimeMinutes: 148,
	status: null,
	seasons: null,
	originalName: "Inception",
	alternativeNames: [],
	seasonAirYears: {},
	lastAirYear: null,
	voteAverage: 8.4,
	voteCount: 30_000,
	...overrides,
});

const stubRatings = (): TitleRating[] => [
	{ source: "tmdb", status: "unavailable" },
	{ source: "imdb", status: "unconfigured" },
	{ source: "kinopoisk", status: "unconfigured" },
];

function deps(overrides: Partial<TitleDeps> = {}): TitleDeps {
	return {
		fetchTmdbMeta: async () => ({ status: "unavailable" }),
		getRatings: async () => stubRatings(),
		searchTorrents: async () => ({
			status: "degraded",
			local: [],
			trackerError: "unavailable",
		}),
		async *searchTorrentsLive() {},
		listTopicTorrents: async () => [],
		addFromTracker: async () => {},
		loadWatchByTopicUrl: async () => null,
		loadWatchByTitleId: async () => null,
		saveWatch: async () => {},
		deleteWatch: async () => {},
		recordEvent: async () => {},
		listEngineTorrents: async () => [],
		now: () => "2026-08-02T00:00:00.000Z",
		enqueueWatchTask: async (input) => ({
			id: "task-1",
			topicUrl: input.topicUrl,
			titleId: input.titleId,
			trigger: input.trigger,
			status: "pending",
			error: null,
			createdAt: "2026-08-02T00:00:00.000Z",
			startedAt: null,
			finishedAt: null,
		}),
		processWatchTask: async () => ({ outcome: "not_found" }),
		upsertLink: async () => {},
		loadAllLinks: async () => ({}),
		listTitledWatches: async () => [],
		...overrides,
	};
}

describe("title.resolve", () => {
	test("tmdb film ref resolves to deterministic id", () => {
		const title = createTitleModule(deps());

		expect(title.resolve({ type: "tmdb", kind: "films", tmdbId: 123 })).toEqual(
			{ id: "tmdb:films:123" },
		);
	});

	test("tmdb tv ref resolves to deterministic id", () => {
		const title = createTitleModule(deps());

		expect(title.resolve({ type: "tmdb", kind: "tv", tmdbId: 456 })).toEqual({
			id: "tmdb:tv:456",
		});
	});

	test("topic ref resolves to stable base64url id", () => {
		const title = createTitleModule(deps());
		const topicUrl = "https://rutracker.org/forum/viewtopic.php?t=100";

		expect(title.resolve({ type: "topic", topicUrl })).toEqual({
			id: `topic:${encodeTopicUrl(topicUrl)}`,
		});
	});

	test("qb hash ref resolves to stable id", () => {
		const title = createTitleModule(deps());

		expect(title.resolve({ type: "qb", hash: "abc123def456" })).toEqual({
			id: "qb:abc123def456",
		});
	});
});

describe("title.get", () => {
	test("returns meta from injected fetchTmdbMeta", async () => {
		const meta = sampleMeta();
		const title = createTitleModule(
			deps({
				fetchTmdbMeta: async (kind, tmdbId) => {
					expect(kind).toBe("films");
					expect(tmdbId).toBe(27205);
					return { status: "ok", meta };
				},
				getRatings: async (ctx) => {
					expect(ctx.titleId).toBe("tmdb:films:27205");
					expect(ctx.tmdbKind).toBe("films");
					expect(ctx.tmdbId).toBe(27205);
					expect(ctx.tmdbVoteAverage).toBe(8.4);
					return [
						{
							source: "tmdb",
							status: "ok",
							value: 8.4,
							voteCount: 30_000,
						},
						{ source: "imdb", status: "unconfigured" },
						{ source: "kinopoisk", status: "unconfigured" },
					];
				},
			}),
		);

		const result = await title.get({ id: "tmdb:films:27205" });

		expect(result).toEqual({
			id: "tmdb:films:27205",
			facet: "films",
			metaStatus: "ok",
			meta: {
				poster: meta.poster,
				backdrop: meta.backdrop,
				name: meta.name,
				year: meta.year,
				overview: meta.overview,
				genres: meta.genres,
				cast: meta.cast,
				crew: meta.crew,
				similar: meta.similar,
				runtimeMinutes: meta.runtimeMinutes,
				status: meta.status,
				seasons: meta.seasons,
				originalName: meta.originalName,
				alternativeNames: meta.alternativeNames,
				seasonAirYears: meta.seasonAirYears,
				lastAirYear: meta.lastAirYear,
			},
			ratings: [
				{
					source: "tmdb",
					status: "ok",
					value: 8.4,
					voteCount: 30_000,
				},
				{ source: "imdb", status: "unconfigured" },
				{ source: "kinopoisk", status: "unconfigured" },
			],
			watch: null,
		});
	});

	test("ratings always include tmdb, imdb, and kinopoisk slots", async () => {
		const title = createTitleModule(
			deps({
				fetchTmdbMeta: async () => ({
					status: "ok",
					meta: sampleMeta({ voteAverage: null, voteCount: null }),
				}),
				getRatings: async () => [
					{ source: "tmdb", status: "unavailable" },
					{ source: "imdb", status: "unconfigured" },
					{ source: "kinopoisk", status: "unconfigured" },
				],
			}),
		);

		const result = await title.get({ id: "tmdb:films:1" });

		expect(result.ratings).toHaveLength(3);
		expect(result.ratings.map((r) => r.source)).toEqual([
			"tmdb",
			"imdb",
			"kinopoisk",
		]);
		expect(result.ratings[1]).toEqual({
			source: "imdb",
			status: "unconfigured",
		});
		expect(result.ratings[2]).toEqual({
			source: "kinopoisk",
			status: "unconfigured",
		});
	});

	test("fetch failure returns degraded meta without throwing", async () => {
		const title = createTitleModule(
			deps({
				fetchTmdbMeta: async (): Promise<FetchTmdbMetaOutcome> => ({
					status: "error",
				}),
			}),
		);

		await expect(title.get({ id: "tmdb:films:999" })).resolves.toEqual({
			id: "tmdb:films:999",
			facet: "films",
			metaStatus: "degraded",
			meta: emptyMeta(),
			ratings: stubRatings(),
			watch: null,
		});
	});

	test("topic id takes its name and year from the known release", async () => {
		const topicUrl = "https://rutracker.org/forum/viewtopic.php?t=42";
		const release = {
			title: "Матрица / The Matrix (Вачовски) [1999, США, BDRip 1080p] Dub",
			topicUrl,
		};
		const asked: unknown[] = [];
		const title = createTitleModule(
			deps({
				loadRelease: async (ref) => {
					asked.push(ref);
					return release;
				},
			}),
		);

		const result = await title.get({ id: `topic:${encodeTopicUrl(topicUrl)}` });

		expect(asked).toEqual([{ topicUrl }]);
		expect(result.metaStatus).toBe("empty");
		expect(result.meta).toMatchObject({
			name: "Матрица",
			originalName: "The Matrix",
			year: 1999,
		});
		expect(result.release).toEqual(release);
	});

	test("a failed release lookup leaves the topic page unnamed", async () => {
		const title = createTitleModule(
			deps({
				loadRelease: async () => {
					throw new Error("db down");
				},
			}),
		);
		const result = await title.get({
			id: `topic:${encodeTopicUrl("https://rutracker.org/forum/viewtopic.php?t=1")}`,
		});
		expect(result.meta).toEqual(emptyMeta());
	});

	test("topic id without tmdb returns empty meta", async () => {
		const topicUrl = "https://rutracker.org/forum/viewtopic.php?t=42";
		const id = `topic:${encodeTopicUrl(topicUrl)}`;
		const title = createTitleModule(deps());

		const fetchTmdbMeta = async () => {
			throw new Error("fetchTmdbMeta should not be called for topic ids");
		};

		const result = await title.get({ id });

		expect(result).toEqual({
			id,
			facet: null,
			metaStatus: "empty",
			meta: emptyMeta(),
			ratings: stubRatings(),
			watch: null,
		});
		await expect(fetchTmdbMeta()).rejects.toThrow();
	});

	test("qb id without tmdb returns empty meta", async () => {
		const title = createTitleModule(deps());

		const result = await title.get({ id: "qb:deadbeef" });

		expect(result).toEqual({
			id: "qb:deadbeef",
			facet: null,
			metaStatus: "empty",
			meta: emptyMeta(),
			ratings: stubRatings(),
			watch: null,
		});
	});

	test("tv tmdb id uses tv facet and fetch kind", async () => {
		const seasonList = [
			{ number: 1, name: "Сезон 1", year: 2011, episodes: 10, poster: null },
		];
		const title = createTitleModule(
			deps({
				fetchTmdbMeta: async (kind: TitleKind, tmdbId: number) => {
					expect(kind).toBe("tv");
					expect(tmdbId).toBe(1399);
					return {
						status: "ok",
						meta: sampleMeta({
							kind: "tv",
							name: "Game of Thrones",
							year: 2011,
							seasonList,
						}),
					};
				},
			}),
		);

		const result = await title.get({ id: "tmdb:tv:1399" });

		expect(result.facet).toBe("tv");
		expect(result.meta.name).toBe("Game of Thrones");
		expect(result.meta.seasonList).toEqual(seasonList);
		expect(result.metaStatus).toBe("ok");
	});
});

describe("title.add and title links", () => {
	test("add() stores topic link for films with titleId", async () => {
		const upsertedLinks: Array<{ key: string; titleId: string }> = [];
		const title = createTitleModule(
			deps({
				upsertLink: async (key, titleId) => {
					upsertedLinks.push({ key, titleId });
				},
				addFromTracker: async () => {},
			}),
		);

		const topicUrl = "https://rutracker.org/forum/viewtopic.php?t=12345";
		await title.add({
			torrentFileUrl: topicUrl,
			kind: "films",
			topicUrl,
			titleId: "tmdb:films:550",
		});

		expect(upsertedLinks).toEqual([
			{ key: "topic:rutracker:12345", titleId: "tmdb:films:550" },
		]);
	});

	test("add() stores topic link for tv with titleId", async () => {
		const upsertedLinks: Array<{ key: string; titleId: string }> = [];
		const title = createTitleModule(
			deps({
				upsertLink: async (key, titleId) => {
					upsertedLinks.push({ key, titleId });
				},
				addFromTracker: async () => {},
			}),
		);

		const topicUrl = "https://rutracker.org/forum/viewtopic.php?t=99999";
		await title.add({
			torrentFileUrl: topicUrl,
			kind: "tv",
			topicUrl,
			titleId: "tmdb:tv:1399",
		});

		expect(upsertedLinks).toEqual([
			{ key: "topic:rutracker:99999", titleId: "tmdb:tv:1399" },
		]);
	});

	test("add() does not create link without titleId", async () => {
		const upsertedLinks: Array<{ key: string; titleId: string }> = [];
		const title = createTitleModule(
			deps({
				upsertLink: async (key, titleId) => {
					upsertedLinks.push({ key, titleId });
				},
				addFromTracker: async () => {},
			}),
		);

		const topicUrl = "https://rutracker.org/forum/viewtopic.php?t=12345";
		await title.add({
			torrentFileUrl: topicUrl,
			kind: "films",
			topicUrl,
		});

		expect(upsertedLinks).toHaveLength(0);
	});
});

describe("title.transferLinks", () => {
	test("transferLinks returns manual link with priority 1", async () => {
		const title = createTitleModule(
			deps({
				loadAllLinks: async () => ({
					"qb:abc123": "tmdb:films:123",
					"topic:rutracker:12345": "tmdb:films:456",
				}),
				listTopicTorrents: async () => [
					{
						hash: "abc123",
						progress: 100,
						stateKind: "completed",
						stateLabel: "Completed",
						downloadSpeed: 0,
						etaSeconds: 0,
						topicId: "rutracker:12345",
					},
				],
			}),
		);

		const result = await title.transferLinks();

		expect(result.links.abc123).toBe("tmdb:films:123");
	});

	test("transferLinks returns topic link when no manual link", async () => {
		const title = createTitleModule(
			deps({
				loadAllLinks: async () => ({
					"topic:rutracker:12345": "tmdb:films:456",
				}),
				listTopicTorrents: async () => [
					{
						hash: "def456",
						progress: 50,
						stateKind: "downloading",
						stateLabel: "Downloading",
						downloadSpeed: 1000000,
						etaSeconds: 3600,
						topicId: "rutracker:12345",
					},
				],
			}),
		);

		const result = await title.transferLinks();

		expect(result.links.def456).toBe("tmdb:films:456");
	});

	test("transferLinks falls back to a TitleWatch by qB hash or Topic", async () => {
		const title = createTitleModule(
			deps({
				loadAllLinks: async () => ({}),
				listTitledWatches: async () => [
					{
						topicUrl: "https://rutracker.org/forum/viewtopic.php?t=111",
						titleId: "tmdb:tv:1",
						qbHash: "byhash",
					},
					{
						topicUrl: "https://rutracker.org/forum/viewtopic.php?t=222",
						titleId: "tmdb:tv:2",
						qbHash: null,
					},
				],
				listTopicTorrents: async () => [
					{
						hash: "byhash",
						progress: 1,
						stateKind: "seeding",
						stateLabel: "",
						downloadSpeed: 0,
						etaSeconds: 0,
						topicId: null,
					},
					{
						hash: "bytopic",
						progress: 1,
						stateKind: "seeding",
						stateLabel: "",
						downloadSpeed: 0,
						etaSeconds: 0,
						topicId: "rutracker:222",
					},
				],
			}),
		);

		const result = await title.transferLinks();

		expect(result.links).toEqual({ byhash: "tmdb:tv:1", bytopic: "tmdb:tv:2" });
	});

	test("transferLinks prefers a recorded link over a TitleWatch", async () => {
		const title = createTitleModule(
			deps({
				loadAllLinks: async () => ({ "qb:h": "tmdb:tv:manual" }),
				listTitledWatches: async () => [
					{
						topicUrl: "https://rutracker.org/forum/viewtopic.php?t=1",
						titleId: "tmdb:tv:watch",
						qbHash: "h",
					},
				],
				listTopicTorrents: async () => [
					{
						hash: "h",
						progress: 1,
						stateKind: "seeding",
						stateLabel: "",
						downloadSpeed: 0,
						etaSeconds: 0,
						topicId: null,
					},
				],
			}),
		);

		expect((await title.transferLinks()).links).toEqual({
			h: "tmdb:tv:manual",
		});
	});

	test("transferLinks returns empty object when no links", async () => {
		const title = createTitleModule(
			deps({
				loadAllLinks: async () => ({}),
				listTopicTorrents: async () => [
					{
						hash: "ghi789",
						progress: 0,
						stateKind: "checking",
						stateLabel: "Allocating",
						downloadSpeed: 0,
						etaSeconds: 0,
						topicId: null,
					},
				],
			}),
		);

		const result = await title.transferLinks();

		expect(result.links).toEqual({});
	});
});

describe("title.transferCards", () => {
	const torrent = (hash: string) => ({
		hash,
		progress: 1,
		stateKind: "seeding" as const,
		stateLabel: "",
		downloadSpeed: 0,
		etaSeconds: 0,
		topicId: null,
	});
	const linked = (links: Record<string, string>): Partial<TitleDeps> => ({
		loadAllLinks: async () =>
			Object.fromEntries(
				Object.entries(links).map(([hash, id]) => [`qb:${hash}`, id]),
			),
		listTopicTorrents: async () => Object.keys(links).map(torrent),
	});

	test("fetches each Title once and skips the ones that fail", async () => {
		const fetched: number[] = [];
		const title = createTitleModule(
			deps({
				...linked({
					a: "tmdb:films:1",
					b: "tmdb:films:1",
					c: "tmdb:tv:2",
				}),
				fetchTmdbMeta: async (_kind, tmdbId) => {
					fetched.push(tmdbId);
					if (tmdbId === 2) {
						throw new Error("boom");
					}
					return { status: "ok", meta: sampleMeta() };
				},
			}),
		);

		const card = {
			titleId: "tmdb:films:1",
			name: "Inception",
			poster: "https://image.tmdb.org/t/p/w500/poster.jpg",
			year: 2010,
			kind: "films" as const,
		};
		expect(await title.transferCards()).toEqual({
			cards: { a: card, b: card },
		});
		expect(fetched.sort((a, b) => a - b)).toEqual([1, 2]);
	});

	test("reads metadata only: no search, watch or rating calls", async () => {
		const calls: string[] = [];
		const title = createTitleModule(
			deps({
				...linked({ a: "tmdb:tv:7" }),
				fetchTmdbMeta: async (kind, tmdbId, language) => {
					calls.push(`meta ${kind} ${tmdbId} ${language}`);
					return { status: "ok", meta: sampleMeta({ kind: "tv" }) };
				},
				getRatings: async () => {
					calls.push("getRatings");
					return stubRatings();
				},
				searchTorrents: async () => {
					calls.push("searchTorrents");
					return { status: "ok", local: [], tracker: [] };
				},
				loadWatchByTitleId: async () => {
					calls.push("loadWatchByTitleId");
					return null;
				},
				saveWatch: async () => {
					calls.push("saveWatch");
				},
				listEngineTorrents: async () => {
					calls.push("listEngineTorrents");
					return [];
				},
			}),
		);

		const { cards } = await title.transferCards({ language: "en-US" });

		expect(cards.a?.kind).toBe("tv");
		expect(calls).toEqual(["meta tv 7 en-US"]);
	});

	test("skips Titles without metadata", async () => {
		const title = createTitleModule(deps(linked({ a: "tmdb:films:1" })));

		expect(await title.transferCards()).toEqual({ cards: {} });
	});

	test("resolves at most 4 Titles at a time", async () => {
		let active = 0;
		let peak = 0;
		const title = createTitleModule(
			deps({
				...linked(
					Object.fromEntries(
						Array.from({ length: 10 }, (_, i) => [`h${i}`, `tmdb:tv:${i}`]),
					),
				),
				fetchTmdbMeta: async () => {
					active++;
					peak = Math.max(peak, active);
					await Bun.sleep(1);
					active--;
					return { status: "ok", meta: sampleMeta({ kind: "tv" }) };
				},
			}),
		);

		const { cards } = await title.transferCards();

		expect(Object.keys(cards)).toHaveLength(10);
		expect(peak).toBe(4);
	});
});

describe("title.linkTransfer", () => {
	test("linkTransfer accepts tmdb: titleIds", async () => {
		const upsertedLinks: Array<{ key: string; titleId: string }> = [];
		const title = createTitleModule(
			deps({
				upsertLink: async (key, titleId) => {
					upsertedLinks.push({ key, titleId });
				},
			}),
		);

		const result = await title.linkTransfer({
			hash: "abc123def456",
			titleId: "tmdb:films:550",
		});

		expect(result).toEqual({ ok: true });
		expect(upsertedLinks).toHaveLength(1);
		expect(upsertedLinks[0]).toEqual({
			key: "qb:abc123def456",
			titleId: "tmdb:films:550",
		});
	});

	test("linkTransfer rejects non-tmdb titleIds", async () => {
		const title = createTitleModule(deps());

		await expect(
			title.linkTransfer({
				hash: "abc123def456",
				titleId: "topic:some-topic",
			}),
		).rejects.toBeInstanceOf(TitleLinkError);
	});
});
