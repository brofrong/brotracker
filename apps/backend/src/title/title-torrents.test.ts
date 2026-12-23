import { describe, expect, test } from "bun:test";

import { createTitleModule, type TitleDeps } from "./title";
import type { TitleRating, TitleTorrentCandidate } from "./title.types";

const stubRatings = (): TitleRating[] => [
	{ source: "tmdb", status: "unavailable" },
	{ source: "imdb", status: "unconfigured" },
	{ source: "kinopoisk", status: "unconfigured" },
];

const candidate = (
	overrides: Partial<TitleTorrentCandidate> = {},
): TitleTorrentCandidate => ({
	torrentId: "100",
	title: "Inception 2010 1080p",
	size: 8e9,
	seeds: 50,
	leeches: 2,
	torrentFileUrl: "https://rutracker.org/forum/dl.php?t=100",
	topicUrl: "https://rutracker.org/forum/viewtopic.php?t=100",
	hdr: "SDR",
	resolution: "1080p",
	forumId: "2198",
	...overrides,
});

function deps(overrides: Partial<TitleDeps> = {}): TitleDeps {
	return {
		fetchTmdbMeta: async () => ({
			status: "ok",
			meta: {
				kind: "films",
				poster: null,
				backdrop: null,
				name: "Inception",
				year: 2010,
				overview: null,
				genres: [],
				cast: [],
				crew: [],
				similar: [],
				runtimeMinutes: 148,
				status: null,
				seasons: null,
				originalName: "Inception",
				alternativeNames: [],
				seasonAirYears: {},
				lastAirYear: null,
				voteAverage: 8,
				voteCount: 1,
			},
		}),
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

describe("title.torrents", () => {
	test("returns scored candidates from tracker sorted by quality", async () => {
		const title = createTitleModule(
			deps({
				searchTorrents: async (query) => {
					expect(query).toBe("Inception");
					return {
						status: "ok",
						local: [],
						tracker: [
							candidate({
								torrentId: "1",
								topicUrl: "https://rutracker.org/forum/viewtopic.php?t=1",
								torrentFileUrl: "https://rutracker.org/forum/dl.php?t=1",
								resolution: "720p",
								seeds: 5,
								size: 4e9,
							}),
							candidate({
								torrentId: "2",
								topicUrl: "https://rutracker.org/forum/viewtopic.php?t=2",
								torrentFileUrl: "https://rutracker.org/forum/dl.php?t=2",
								resolution: "4K",
								hdr: "HDR",
								seeds: 20,
								size: 20e9,
							}),
						],
					};
				},
			}),
		);

		const result = await title.torrents({ id: "tmdb:films:27205" });

		expect(result.status).toBe("ok");
		expect(result.items).toHaveLength(2);
		expect(result.items[0]?.torrentId).toBe("2");
		expect(result.items[0]?.badges).toEqual(["4K", "HDR"]);
		expect(result.items[0]?.qualityScore).toBeGreaterThan(
			result.items[1]?.qualityScore ?? 0,
		);
		expect(result.items[0]?.transfer).toBeNull();
	});

	test("attaches transfer when topic tag matches a live torrent", async () => {
		const title = createTitleModule(
			deps({
				searchTorrents: async () => ({
					status: "ok",
					local: [],
					tracker: [candidate()],
				}),
				listTopicTorrents: async () => [
					{
						hash: "deadbeef",
						progress: 0.65,
						stateKind: "downloading",
						stateLabel: "Загрузка",
						downloadSpeed: 2_000_000,
						etaSeconds: 600,
						topicId: "rutracker:100",
					},
				],
			}),
		);

		const result = await title.torrents({ id: "tmdb:films:1" });

		expect(result.items[0]?.transfer).toEqual({
			hash: "deadbeef",
			progress: 0.65,
			stateKind: "downloading",
			stateLabel: "Загрузка",
			downloadSpeed: 2_000_000,
			etaSeconds: 600,
		});
	});

	test("falls back to local when tracker is unavailable (degraded)", async () => {
		const title = createTitleModule(
			deps({
				searchTorrents: async (query) => {
					expect(query).toBe("Inception");
					return {
						status: "degraded",
						local: [candidate({ torrentId: "9" })],
						trackerError: "unavailable",
					};
				},
			}),
		);

		const result = await title.torrents({ id: "tmdb:films:1" });

		expect(result.status).toBe("degraded");
		expect(result.items).toHaveLength(1);
		expect(result.items[0]?.torrentId).toBe("9");
		expect(result.items[0]?.source).toBe("local");
	});

	test("returns empty when title has no searchable name", async () => {
		const title = createTitleModule(
			deps({
				fetchTmdbMeta: async () => ({ status: "unavailable" }),
				searchTorrents: async () => {
					throw new Error("should not search without a name");
				},
			}),
		);

		const result = await title.torrents({ id: "tmdb:films:1" });

		expect(result).toEqual({ status: "empty", items: [] });
	});
	test("uses optional query override instead of title name", async () => {
		const title = createTitleModule(
			deps({
				searchTorrents: async (query) => {
					expect(query).toBe("Inception сезон 2");
					return {
						status: "ok",
						local: [],
						tracker: [candidate({ torrentId: "42" })],
					};
				},
			}),
		);

		const result = await title.torrents({
			id: "tmdb:films:1",
			query: "Inception сезон 2",
		});

		expect(result.status).toBe("ok");
		expect(result.items).toHaveLength(1);
		expect(result.items[0]?.torrentId).toBe("42");
	});

	test("Inception 2010 1080p matches Inception/2010 title", async () => {
		const title = createTitleModule(
			deps({
				searchTorrents: async () => ({
					status: "ok",
					local: [],
					tracker: [candidate({ title: "Inception 2010 1080p" })],
				}),
			}),
		);

		const result = await title.torrents({ id: "tmdb:films:27205" });

		expect(result.items).toHaveLength(1);
		expect(result.items[0]?.matches).toBe(true);
	});

	test("marks releases of other titles as not matching", async () => {
		const title = createTitleModule(
			deps({
				fetchTmdbMeta: async () => ({
					status: "ok",
					meta: {
						kind: "films",
						poster: null,
						backdrop: null,
						name: "Одиссея",
						year: 2026,
						overview: null,
						genres: [],
						cast: [],
						crew: [],
						similar: [],
						runtimeMinutes: null,
						status: null,
						seasons: null,
						originalName: "The Odyssey",
						alternativeNames: [],
						seasonAirYears: {},
						lastAirYear: null,
						voteAverage: null,
						voteCount: null,
					},
				}),
				searchTorrents: async () => ({
					status: "ok",
					local: [],
					tracker: [
						candidate({
							torrentId: "1",
							title: "Одиссея / The Odyssey [2026, WEB-DL 1080p]",
						}),
						candidate({
							torrentId: "2",
							title:
								"Космическая одиссея / 2001: A Space Odyssey [1968, BDRip 1080p]",
						}),
					],
				}),
			}),
		);

		const result = await title.torrents({ id: "tmdb:films:1" });

		expect(result.items).toHaveLength(2);
		const match = result.items.find((item) => item.torrentId === "1");
		const mismatch = result.items.find((item) => item.torrentId === "2");
		expect(match?.matches).toBe(true);
		expect(mismatch?.matches).toBe(false);
	});

	test("release without a parseable year is kept but not matching", async () => {
		const title = createTitleModule(
			deps({
				fetchTmdbMeta: async () => ({
					status: "ok",
					meta: {
						kind: "films",
						poster: null,
						backdrop: null,
						name: "Одиссея",
						year: 2026,
						overview: null,
						genres: [],
						cast: [],
						crew: [],
						similar: [],
						runtimeMinutes: null,
						status: null,
						seasons: null,
						originalName: "The Odyssey",
						alternativeNames: [],
						seasonAirYears: {},
						lastAirYear: null,
						voteAverage: null,
						voteCount: null,
					},
				}),
				searchTorrents: async () => ({
					status: "ok",
					local: [],
					tracker: [
						candidate({
							torrentId: "1",
							title: "Одиссея WEB-DL 1080p",
						}),
					],
				}),
			}),
		);

		const result = await title.torrents({ id: "tmdb:films:1" });

		expect(result.items).toHaveLength(1);
		expect(result.items[0]?.matches).toBe(false);
	});

	test("everything matches when the title has no metadata", async () => {
		const title = createTitleModule(
			deps({
				fetchTmdbMeta: async () => ({ status: "error" }),
				searchTorrents: async (query) => {
					expect(query).toBe("Одиссея");
					return {
						status: "ok",
						local: [],
						tracker: [
							candidate({
								torrentId: "1",
								title: "Одиссея / The Odyssey [2026, WEB-DL 1080p]",
							}),
							candidate({
								torrentId: "2",
								title:
									"Космическая одиссея / 2001: A Space Odyssey [1968, BDRip 1080p]",
							}),
						],
					};
				},
			}),
		);

		const result = await title.torrents({
			id: "qb:abc",
			query: "Одиссея",
		});

		expect(result.items).toHaveLength(2);
		expect(result.items.every((item) => item.matches)).toBe(true);
	});
});

describe("title.torrentsLive", () => {
	const input = {
		id: "tmdb:films:27205",
		query: "Inception",
		language: "en-US",
	};

	test("passes every snapshot on, checking releases against the Title", async () => {
		const asked: unknown[] = [];
		const title = createTitleModule(
			deps({
				searchTorrentsLive: async function* (query, control) {
					asked.push(query, control.retryFailed);
					yield {
						sources: [{ source: "rutor", status: "searching" }],
						results: [],
					};
					yield {
						sources: [{ source: "rutor", status: "done", found: 2 }],
						results: [
							candidate({ torrentId: "rutor:1" }),
							candidate({ torrentId: "rutor:2", title: "Other Film 1999" }),
						],
					};
				},
			}),
		);

		const snapshots = await Array.fromAsync(
			title.torrentsLive(input, { retryFailed: true }),
		);

		expect(asked).toEqual(["Inception", true]);
		expect(snapshots.map((s) => s.sources[0]?.status)).toEqual([
			"searching",
			"done",
		]);
		expect(snapshots[1]?.results.map((r) => [r.torrentId, r.matches])).toEqual([
			["rutor:1", true],
			["rutor:2", false],
		]);
	});

	test("still streams when TMDB is down: every release matches", async () => {
		const title = createTitleModule(
			deps({
				fetchTmdbMeta: async () => {
					throw new Error("offline");
				},
				searchTorrentsLive: async function* () {
					yield { sources: [], results: [candidate({ title: "Whatever" })] };
				},
			}),
		);

		const [snapshot] = await Array.fromAsync(title.torrentsLive(input));

		expect(snapshot?.results[0]?.matches).toBe(true);
	});
});

describe("title.add", () => {
	test("adds via injected addFromTracker with topic id and kind", async () => {
		const calls: Array<{
			torrentFileUrl: string;
			kind: "films" | "tv";
			topicId: string | null;
		}> = [];

		const title = createTitleModule(
			deps({
				addFromTracker: async (torrentFileUrl, kind, topicId) => {
					calls.push({ torrentFileUrl, kind, topicId });
				},
			}),
		);

		await expect(
			title.add({
				torrentFileUrl: "https://rutracker.org/forum/dl.php?t=100",
				kind: "films",
				topicUrl: "https://rutracker.org/forum/viewtopic.php?t=100",
			}),
		).resolves.toEqual({ ok: true });

		expect(calls).toEqual([
			{
				torrentFileUrl: "https://rutracker.org/forum/dl.php?t=100",
				kind: "films",
				topicId: "rutracker:100",
			},
		]);
	});

	test("rejects when topic id cannot be extracted", async () => {
		const title = createTitleModule(deps());

		await expect(
			title.add({
				torrentFileUrl: "https://rutracker.org/forum/dl.php?t=100",
				kind: "films",
				topicUrl: "https://example.com/",
			}),
		).rejects.toThrow(/topic/i);
	});
});
