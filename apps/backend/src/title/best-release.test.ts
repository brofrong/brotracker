import { describe, expect, test } from "bun:test";

import { DEFAULT_WATCHLIST_SETTINGS } from "../settings/watchlist-settings";
import { createBestRelease } from "./best-release";
import type { Title, TitleTorrentCandidate } from "./title.types";

const candidate = (
	overrides: Partial<TitleTorrentCandidate> = {},
): TitleTorrentCandidate => ({
	torrentId: "rutracker:100",
	title: "Одиссея / The Odyssey / 2026 / ДБ / WEB-DL (1080p)",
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

const film = {
	id: "tmdb:films:1",
	facet: "films",
	meta: {
		name: "Одиссея",
		originalName: "The Odyssey",
		alternativeNames: [],
		year: 2026,
		seasons: null,
		seasonAirYears: {},
		lastAirYear: null,
	},
} as unknown as Title;

function setup(answers: Record<string, TitleTorrentCandidate[]>, live = false) {
	const asked: string[] = [];
	const find = createBestRelease({
		getTitle: async () => film,
		searchTracker: async (query) => {
			asked.push(query);
			return answers[query] ?? [];
		},
		loadRules: async () => DEFAULT_WATCHLIST_SETTINGS,
		loadWanted: async () => null,
		listTopicTorrents: async () => {
			if (!live) throw new Error("engine down");
			return [
				{
					hash: "h",
					topicId: "rutracker:100",
					progress: 1,
					stateKind: "seeding",
					stateLabel: "",
				} as never,
			];
		},
	});
	return { asked, run: () => find({ titleId: film.id, season: null }) };
}

describe("best release", () => {
	test("stops at the precise queries when they give a good release", async () => {
		const { asked, run } = setup({ "The Odyssey 2026": [candidate()] });
		expect(await run()).toMatchObject({
			torrentId: "rutracker:100",
			reasons: [],
			isInDownloads: false,
		});
		expect(asked).toEqual(["The Odyssey 2026", "Одиссея 2026"]);
	});

	test("asks by the bare name before settling for a compromise", async () => {
		const { run } = setup({
			"The Odyssey 2026": [
				candidate({
					torrentId: "rutracker:1",
					title: "Одиссея / The Odyssey / 2026 / ДБ / WEB-DL (720p)",
					resolution: "720p",
				}),
			],
			"The Odyssey": [candidate({ torrentId: "rutracker:2" })],
		});
		expect(await run()).toMatchObject({
			torrentId: "rutracker:2",
			reasons: [],
		});
	});

	test("says when the release is already in the downloads, or there is none", async () => {
		const held = setup({ "The Odyssey 2026": [candidate()] }, true);
		expect(await held.run()).toMatchObject({ isInDownloads: true });
		expect(await setup({}).run()).toBeNull();
	});
});
