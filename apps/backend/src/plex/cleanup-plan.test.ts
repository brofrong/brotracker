import { describe, expect, test } from "bun:test";

import type { TorrentFiles } from "../engine/engine.types";
import { type CleanupPlanInput, planCleanup } from "./cleanup-plan";
import type { PlexItem, PlexView } from "./plex.types";

const DAY = 24 * 60 * 60 * 1000;
const day = (n: number) => 1_000 * DAY + n * DAY;
const OWNER = 1;
const KID = 7;

function torrent(
	id: string,
	paths: string[],
	overrides: Partial<TorrentFiles> = {},
): TorrentFiles {
	return {
		id,
		name: id,
		topicId: null,
		folder: "/downloads/tv",
		state: "live",
		isKept: false,
		isCompleted: true,
		files: paths.map((path, index) => ({
			index,
			path: `/downloads/${path}`,
			length: 1000,
			included: true,
			isDone: true,
			playable: path.endsWith(".mkv"),
			isSample: false,
		})),
		...overrides,
	};
}

function item(
	ratingKey: string,
	path: string,
	overrides: Partial<PlexItem> = {},
): PlexItem {
	const isEpisode = path.startsWith("tv/");
	return {
		ratingKey,
		kind: isEpisode ? "tv" : "films",
		title: "Title",
		year: null,
		showKey: isEpisode ? "show" : null,
		season: isEpisode ? 1 : null,
		files: [`/tor/${path}`],
		isWatched: false,
		isStarted: false,
		lastViewedAt: null,
		addedAt: day(0),
		...overrides,
	};
}

const view = (ratingKey: string, at: number, accountId = OWNER): PlexView => ({
	accountId,
	ratingKey,
	showKey: null,
	season: null,
	episode: null,
	viewedAt: day(at),
});

const plan = (input: Partial<CleanupPlanInput>) =>
	planCleanup({
		root: "/downloads",
		torrents: [],
		trackedHashes: new Set(),
		items: [],
		views: [],
		playback: [],
		afterDays: 14,
		...input,
	});

const film = {
	torrents: [torrent("a", ["movies/A.mkv"])],
	items: [item("1", "movies/A.mkv")],
};
const season = {
	torrents: [torrent("s", ["tv/S/E1.mkv", "tv/S/E2.mkv"])],
	items: [item("1", "tv/S/E1.mkv"), item("2", "tv/S/E2.mkv")],
};

describe("planCleanup", () => {
	test("a watched film may go some days after the last view by anybody", () => {
		const [found] = plan({
			...film,
			views: [view("1", 10), view("1", 20, KID)],
		});

		expect(found).toMatchObject({
			hash: "a",
			bytes: 1000,
			lastActivityAt: day(20),
			availableAt: day(34),
			isUnfinished: false,
		});
	});

	test("nobody has watched it: not offered", () => {
		expect(plan(film)).toEqual([]);
	});

	test("marked as watched counts without a view in the history", () => {
		const items = [
			item("1", "movies/A.mkv", { isWatched: true, lastViewedAt: day(5) }),
		];
		expect(plan({ ...film, items })[0]?.availableAt).toBe(day(19));
	});

	test("views from before it was downloaded again do not count", () => {
		const items = [
			item("1", "movies/A.mkv", {
				addedAt: day(100),
				isWatched: true,
				lastViewedAt: day(10),
			}),
		];
		expect(plan({ ...film, items, views: [view("1", 10)] })).toEqual([]);
	});

	test("a season with an unwatched episode is not offered", () => {
		expect(plan({ ...season, views: [view("1", 10)] })).toEqual([]);
	});

	test("somebody in the middle of the season holds it longer", () => {
		const views = [view("1", 1), view("2", 2), view("1", 10, KID)];

		expect(plan({ ...season, views })[0]).toMatchObject({
			availableAt: day(40),
			isUnfinished: true,
			seasons: [1],
		});
	});

	test("a film somebody stopped halfway is held longer, a finished one is not", () => {
		const views = [view("1", 1), view("1", 10, KID)];
		const seen = (at: number) => [
			{ accountId: KID, ratingKey: "1", lastSeenAt: day(at) },
		];

		expect(plan({ ...film, views, playback: seen(12) })[0]).toMatchObject({
			availableAt: day(42),
			isUnfinished: true,
		});
		// The credits, a few minutes after Plex counted the view.
		expect(plan({ ...film, views, playback: seen(10.01) })[0]).toMatchObject({
			availableAt: day(24.01),
			isUnfinished: false,
		});
	});

	test("leaves out what is tracked, unfinished, or unknown to Plex", () => {
		const views = [view("1", 1), view("2", 1)];
		expect(plan({ ...film, views, trackedHashes: new Set(["a"]) })).toEqual([]);
		expect(
			plan({
				...film,
				views,
				torrents: [torrent("a", ["movies/A.mkv"], { isCompleted: false })],
			}),
		).toEqual([]);
		expect(
			plan({
				...season,
				views,
				torrents: [torrent("s", ["tv/S/E1.mkv", "tv/S/E2.mkv", "tv/S/E3.mkv"])],
			}),
		).toEqual([]);
	});

	test("the same file name in another folder is another film", () => {
		const items = [
			item("1", "movies/A.mkv"),
			item("2", "kids/A.mkv", { files: ["/raid/kids/A.mkv"] }),
		];
		expect(plan({ ...film, items, views: [view("2", 1)] })).toEqual([]);
	});

	test("the longest untouched goes first", () => {
		const found = plan({
			torrents: [
				torrent("new", ["movies/N.mkv"]),
				torrent("old", ["movies/O.mkv"]),
			],
			items: [item("1", "movies/N.mkv"), item("2", "movies/O.mkv")],
			views: [view("1", 9), view("2", 3)],
		});
		expect(found.map(({ hash }) => hash)).toEqual(["old", "new"]);
	});
});
