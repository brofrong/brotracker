import { describe, expect, it } from "vitest";

import {
	filterChoices,
	filterReleases,
	nextColumnSort,
	type Release,
	sortReleases,
	toRelease,
} from "./release-view";

const release = (
	torrentId: string,
	overrides: Partial<Parameters<typeof toRelease>[0]> = {},
): Release =>
	toRelease({
		torrentId,
		title: "Release",
		category: "0",
		forumId: "0",
		authorId: "",
		size: 1,
		seeds: 1,
		leeches: 0,
		downloads: 0,
		date: "2024-01-01T00:00:00.000Z",
		torrentFileUrl: "https://example.test/file",
		topicUrl: "https://example.test/topic",
		hdr: null,
		resolution: null,
		imageUrl: null,
		...overrides,
	} as Parameters<typeof toRelease>[0]);

const ids = (releases: Release[]) => releases.map((one) => one.torrentId);

const film = release("rutor:1", {
	forumId: "1",
	resolution: "4K",
	seeds: 5,
	size: 60,
});
const game = release("rutor:2", {
	title: "Game (2020) PC | RePack от FitGirl",
	seeds: 90,
	size: 20,
	date: "2020-01-01T00:00:00.000Z" as never,
});
const dead = release("rutracker:3", {
	forumId: "2198",
	resolution: "1080p",
	seeds: 0,
	size: 30,
	date: "" as never,
});
const all = [film, game, dead];

describe("releases of a search", () => {
	it("sorts by one thing; best first is the server's order", () => {
		expect(sortReleases(all, undefined)).toBe(all);
		expect(ids(sortReleases(all, "seeds"))).toEqual([
			"rutor:2",
			"rutor:1",
			"rutracker:3",
		]);
		expect(ids(sortReleases(all, "smallest"))).toEqual([
			"rutor:2",
			"rutracker:3",
			"rutor:1",
		]);
		// A date that couldn't be read goes last, not first.
		expect(ids(sortReleases(all, "newest"))).toEqual([
			"rutor:1",
			"rutor:2",
			"rutracker:3",
		]);
	});

	it("filters by every criterion at once", () => {
		expect(ids(filterReleases(all, {}))).toEqual(ids(all));
		expect(ids(filterReleases(all, { kind: "films" }))).toEqual([
			"rutor:1",
			"rutracker:3",
		]);
		expect(ids(filterReleases(all, { kind: "films", alive: true }))).toEqual([
			"rutor:1",
		]);
		expect(ids(filterReleases(all, { tracker: "rutracker" }))).toEqual([
			"rutracker:3",
		]);
		expect(filterReleases(all, { quality: "720p" })).toEqual([]);
	});

	it("offers only filters that find something", () => {
		expect(filterChoices(all)).toEqual({
			kinds: [
				{ value: "films", count: 2 },
				{ value: "games", count: 1 },
			],
			qualities: [
				{ value: "4K", count: 1 },
				{ value: "1080p", count: 1 },
			],
			trackers: ["rutor", "rutracker"],
			hasDead: true,
		});
	});

	it("a header click walks the column's orders and back", () => {
		expect(nextColumnSort("size", undefined)).toBe("largest");
		expect(nextColumnSort("size", "largest")).toBe("smallest");
		expect(nextColumnSort("size", "smallest")).toBeUndefined();
		expect(nextColumnSort("seeds", "largest")).toBe("seeds");
	});
});
