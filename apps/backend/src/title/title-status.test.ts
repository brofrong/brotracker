import { describe, expect, test } from "bun:test";

import { createTitleStatuses, type TitleStatusDeps } from "./title-status";

const HASH = "a".repeat(40);
const TITLE = "tmdb:films:1";

function statuses(overrides: Partial<TitleStatusDeps> = {}) {
	return createTitleStatuses({
		transferLinks: async () => ({ links: {} }),
		listTopicTorrents: async () => [],
		listWatches: async () => [],
		...overrides,
	});
}

const linked = (...progress: number[]): Partial<TitleStatusDeps> => ({
	transferLinks: async () => ({
		links: Object.fromEntries(progress.map((_, i) => [`${HASH}${i}`, TITLE])),
	}),
	listTopicTorrents: async () =>
		progress.map((value, i) => ({ hash: `${HASH}${i}`, progress: value })),
});

describe("createTitleStatuses", () => {
	test("reads the state of linked transfers", async () => {
		expect(await statuses(linked(1))()).toEqual({
			[TITLE]: { status: "downloaded", progress: null },
		});
		expect(await statuses(linked(0.4))()).toEqual({
			[TITLE]: { status: "downloading", progress: 0.4 },
		});
	});

	test("several downloads show the least complete one", async () => {
		expect(await statuses(linked(1, 0.7, 0.2))()).toEqual({
			[TITLE]: { status: "downloading", progress: 0.2 },
		});
	});

	test("maps watches when nothing is in the engine", async () => {
		const run = statuses({
			listWatches: async () => [
				{ titleId: "tmdb:films:1", watch: "waiting" },
				{ titleId: "tmdb:films:2", watch: "downloading" },
				{ titleId: "tmdb:films:3", watch: "completed" },
				{ titleId: "tmdb:tv:4", watch: "tracking" },
				{ titleId: null, watch: "waiting" },
			],
		});
		expect(await run()).toEqual({
			"tmdb:films:1": { status: "waiting", progress: null },
			"tmdb:films:2": { status: "downloading", progress: null },
			"tmdb:films:3": { status: "downloaded", progress: null },
		});
	});

	test("the engine knows better than the watch", async () => {
		const run = statuses({
			...linked(1),
			listWatches: async () => [
				{ titleId: TITLE, watch: "downloading" },
				{ titleId: TITLE, watch: "waiting" },
			],
		});
		expect(await run()).toEqual({
			[TITLE]: { status: "downloaded", progress: null },
		});
	});

	test("an unreachable engine still leaves the watches", async () => {
		const run = statuses({
			listTopicTorrents: async () => {
				throw new Error("down");
			},
			listWatches: async () => [{ titleId: TITLE, watch: "waiting" }],
		});
		expect(await run()).toEqual({
			[TITLE]: { status: "waiting", progress: null },
		});
	});
});
