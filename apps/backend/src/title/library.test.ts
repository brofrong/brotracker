import { describe, expect, test } from "bun:test";

import {
	createTitleLibrary,
	type HeldTorrent,
	type TitleLibraryDeps,
} from "./library";

const held = (overrides: Partial<HeldTorrent>): HeldTorrent => ({
	hash: "h1",
	topicId: "rutor:1",
	isCompleted: false,
	releaseTitle: null,
	...overrides,
});

const library = (overrides: Partial<TitleLibraryDeps>) =>
	createTitleLibrary({
		listHeldTorrents: async () => [],
		loadAllLinks: async () => ({}),
		listTitledWatches: async () => [],
		listTopicTorrents: async () => [],
		listEngineTorrents: async () => [],
		...overrides,
	});

describe("title library", () => {
	test("tells finished films from running ones and skips unlinked torrents", async () => {
		const { titles } = await library({
			listHeldTorrents: async () => [
				held({ hash: "a", topicId: "rutor:1", isCompleted: true }),
				held({ hash: "b", topicId: "rutor:2" }),
				held({ hash: "c", topicId: "rutor:3" }),
			],
			loadAllLinks: async () => ({
				"topic:rutor:1": "tmdb:films:1",
				"topic:rutor:2": "tmdb:films:2",
			}),
		}).list();

		expect(titles).toEqual({
			"tmdb:films:1": { status: "downloaded", seasons: {} },
			"tmdb:films:2": { status: "downloading", seasons: {} },
		});
	});

	test("live progress finishes a torrent the database has not marked yet", async () => {
		const { titles } = await library({
			listHeldTorrents: async () => [held({ hash: "a" })],
			loadAllLinks: async () => ({ "qb:a": "tmdb:films:1" }),
			listTopicTorrents: async () => [
				{
					hash: "a",
					progress: 1,
					stateKind: "seeding",
					stateLabel: "",
					downloadSpeed: 0,
					etaSeconds: null,
					topicId: null,
				},
			],
		}).list();

		expect(titles["tmdb:films:1"]?.status).toBe("downloaded");
	});

	test("maps releases to seasons, keeping the better copy of each", async () => {
		const { titles } = await library({
			listHeldTorrents: async () => [
				held({
					hash: "pack",
					topicId: "rutor:1",
					isCompleted: true,
					releaseTitle: "Шоу / Show / Сезон: 1-2 [2008, BDRip]",
				}),
				held({
					hash: "s2",
					topicId: "rutor:2",
					releaseTitle: "Шоу / Show / Сезон: 2 / Серии: 1-3 из 13 [2009]",
				}),
				held({
					hash: "s3",
					topicId: "rutor:3",
					releaseTitle: "Шоу / Show / Сезон: 3 / Серии: 1-3 из 13 [2010]",
				}),
			],
			loadAllLinks: async () => ({
				"topic:rutor:1": "tmdb:tv:1",
				"topic:rutor:2": "tmdb:tv:1",
				"topic:rutor:3": "tmdb:tv:1",
			}),
		}).list();

		expect(titles["tmdb:tv:1"]).toEqual({
			status: "downloaded",
			seasons: {
				1: { status: "downloaded", episodes: null },
				2: { status: "downloaded", episodes: null },
				3: { status: "downloading", episodes: { have: 3, total: 13 } },
			},
		});
	});

	test("without a cached release the season comes from the engine's torrent name", async () => {
		const { titles } = await library({
			listHeldTorrents: async () => [held({ hash: "a", isCompleted: true })],
			loadAllLinks: async () => ({ "qb:a": "tmdb:tv:1" }),
			listEngineTorrents: async () => [
				{
					hash: "a",
					name: "Show.S04.1080p.WEB-DL",
					savePath: "/",
					topicId: null,
					size: 1,
				},
			],
		}).list();

		expect(titles["tmdb:tv:1"]?.seasons).toEqual({
			4: { status: "downloaded", episodes: null },
		});
	});
});
