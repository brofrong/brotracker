import { describe, expect, test } from "bun:test";

import { buildTitleMarks } from "./title-marks";

describe("buildTitleMarks", () => {
	test("reads the watchlist when the engine has nothing to say", () => {
		expect(
			buildTitleMarks({
				watches: [
					{ titleId: "tmdb:films:1", watch: "waiting" },
					{ titleId: "tmdb:films:2", watch: "downloading" },
					{ titleId: "tmdb:films:3", watch: "completed" },
					{ titleId: "tmdb:tv:4", watch: "tracking" },
					{ titleId: "tmdb:tv:5", watch: "paused" },
					{ titleId: "tmdb:tv:6", watch: "off" },
					{ titleId: null, watch: "waiting" },
				],
				links: {},
				torrents: [],
			}),
		).toEqual({
			"tmdb:films:1": "waiting",
			"tmdb:films:2": "downloading",
			"tmdb:films:3": "downloaded",
			"tmdb:tv:4": "tracking",
			"tmdb:tv:5": "tracking",
		});
	});

	test("marks linked transfers that were never on the watchlist", () => {
		expect(
			buildTitleMarks({
				watches: [],
				links: { a: "tmdb:films:1", b: "tmdb:films:2" },
				torrents: [
					{ id: "a", progress: 1 },
					{ id: "b", progress: 0.4 },
					{ id: "unlinked", progress: 1 },
				],
			}),
		).toEqual({ "tmdb:films:1": "downloaded", "tmdb:films:2": "downloading" });
	});

	test("live transfers win over the watch state", () => {
		expect(
			buildTitleMarks({
				watches: [
					{ titleId: "tmdb:films:1", watch: "downloading" },
					{ titleId: "tmdb:tv:2", watch: "tracking" },
				],
				links: { a: "tmdb:films:1", b: "tmdb:tv:2" },
				torrents: [
					{ id: "a", progress: 1 },
					{ id: "b", progress: 1 },
				],
			}),
		).toEqual({ "tmdb:films:1": "downloaded", "tmdb:tv:2": "downloaded" });
	});

	test("a second transfer still running shows as downloading", () => {
		const links = { a: "tmdb:tv:1", b: "tmdb:tv:1" };
		const done = { id: "a", progress: 1 };
		const running = { id: "b", progress: 0.2 };
		for (const torrents of [
			[done, running],
			[running, done],
		]) {
			expect(buildTitleMarks({ watches: [], links, torrents })).toEqual({
				"tmdb:tv:1": "downloading",
			});
		}
	});
});
