import { describe, expect, test } from "bun:test";

import type { TorrentFiles } from "../engine/engine.types";
import { type CleanupDeps, createCleanup } from "./cleanup";
import { PlexError, type PlexServer } from "./plex.types";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_000 * DAY;
const GB = 1024 ** 3;

/** Films of 100 GB each, watched so many days ago. */
function setup(
	watchedDaysAgo: Record<string, number>,
	overrides: Partial<CleanupDeps> & {
		mode?: "off" | "suggest" | "auto";
		kept?: string[];
		playing?: string[];
	} = {},
) {
	const names = Object.keys(watchedDaysAgo);
	const torrents = names.map((id): TorrentFiles => ({
		id,
		name: id,
		topicId: null,
		folder: "/downloads",
		state: "live",
		isKept: overrides.kept?.includes(id) ?? false,
		isCompleted: true,
		files: [
			{
				index: 0,
				path: `/downloads/${id}.mkv`,
				length: 100 * GB,
				included: true,
				isDone: true,
				playable: true,
				isSample: false,
			},
		],
	}));
	const server: PlexServer = {
		identity: async () => "server",
		listTitles: async () => [],
		listItems: async () =>
			names.map((id) => ({
				ratingKey: id,
				kind: "films",
				title: id,
				year: null,
				showKey: null,
				season: null,
				files: [`/tor/${id}.mkv`],
				isWatched: false,
				isStarted: false,
				lastViewedAt: null,
				addedAt: 0,
			})),
		listViews: async () =>
			names.map((id) => ({
				accountId: 1,
				ratingKey: id,
				showKey: null,
				season: null,
				episode: null,
				viewedAt: NOW - (watchedDaysAgo[id] ?? 0) * DAY,
			})),
		listPlaying: async () =>
			(overrides.playing ?? []).map((ratingKey) => ({
				accountId: 2,
				ratingKey,
			})),
	};
	const removed: string[] = [];
	const cleanup = createCleanup({
		root: "/downloads",
		loadOptions: async () => ({
			mode: overrides.mode ?? "auto",
			minFreeGb: 300,
			afterDays: 14,
		}),
		getServer: async () => server,
		listTorrentFiles: async () => torrents,
		listTrackedHashes: async () => new Set(),
		listPlayback: async () => [],
		getFreeBytes: async () => 150 * GB,
		removeTorrent: async ({ id }) => {
			removed.push(id);
		},
		now: () => NOW,
		...overrides,
	});
	return { cleanup, removed, run: () => cleanup.runAuto(() => {}) };
}

describe("cleanup", () => {
	test("deletes the longest untouched, and only until enough is free", async () => {
		const { run, removed } = setup({ a: 20, b: 90, c: 50, d: 30 });

		expect(await run()).toEqual({ removed: 2, bytes: 200 * GB });
		expect(removed).toEqual(["b", "c"]);
	});

	test("leaves alone the recent, the kept and what is playing now", async () => {
		const { run, removed } = setup(
			{ recent: 5, kept: 90, playing: 80, old: 70 },
			{ kept: ["kept"], playing: ["playing"] },
		);

		await run();

		expect(removed).toEqual(["old"]);
	});

	test("deletes nothing by itself unless told to, with enough space, or not knowing it", async () => {
		for (const overrides of [
			{ mode: "suggest" as const },
			{ getFreeBytes: async () => 301 * GB },
			{ getFreeBytes: async () => null },
		]) {
			const { run, removed } = setup({ a: 90 }, overrides);
			await run();
			expect(removed).toEqual([]);
		}
	});

	test("deletes nothing while Plex is away", async () => {
		const { run, removed } = setup(
			{ a: 90 },
			{
				getServer: async () => {
					throw new PlexError("down");
				},
			},
		);

		await expect(run()).rejects.toBeInstanceOf(PlexError);
		expect(removed).toEqual([]);
	});

	test("one failed removal does not stop the rest", async () => {
		const removed: string[] = [];
		const { run } = setup(
			{ a: 90, b: 80, c: 70 },
			{
				removeTorrent: async ({ id }) => {
					if (id === "a") throw new Error("busy");
					removed.push(id);
				},
			},
		);

		await run();

		expect(removed).toEqual(["b", "c"]);
	});

	test("by hand only what is on the list can be deleted", async () => {
		const { cleanup, removed } = setup({ a: 1 });

		await cleanup.remove(["a", "stranger"]);

		expect(removed).toEqual(["a"]);
	});
});
