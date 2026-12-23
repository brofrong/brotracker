import { describe, expect, test } from "bun:test";

import type { TrackerSource } from "@brotracker/rutracker-ts/tracker/torrent-id";
import type { SearchResult } from "@brotracker/rutracker-ts/tracker/tracker-interface";

import type { LocalCatalogHit } from "../torrent/torrent.types";
import {
	createLiveSearch,
	type LiveSearchDeps,
	type LiveSearchSnapshot,
	type TrackerAnswer,
} from "./live-search";

const hit = (
	torrentId: string,
	overrides: Partial<SearchResult> = {},
): SearchResult => ({
	torrentId,
	title: `Film ${torrentId}`,
	category: "films",
	forumId: "1",
	authorId: "2",
	size: 1e9,
	seeds: 10,
	leeches: 1,
	downloads: 5,
	date: new Date("2024-01-01T00:00:00Z"),
	torrentFileUrl: "https://example.test/file",
	topicUrl: "https://example.test/topic",
	hdr: "SDR",
	resolution: "1080p",
	...overrides,
});

const cachedHit = (torrentId: string): LocalCatalogHit => ({
	...hit(torrentId),
	imageKey: null,
});

const found = (...results: SearchResult[]): TrackerAnswer => ({
	ok: true,
	results,
});

const timeout = (source: TrackerSource): TrackerAnswer => ({
	ok: false,
	failure: { source, code: "timeout", message: "timeout" },
});

/** Trackers whose answers the test releases by hand. */
function fakeTrackers(sources: TrackerSource[]) {
	const pending = new Map(
		sources.map((source) => [source, Promise.withResolvers<TrackerAnswer>()]),
	);
	return {
		answer: (source: TrackerSource, answer: TrackerAnswer) =>
			pending.get(source)?.resolve(answer),
		deps: {
			listTrackers: async () => sources,
			searchTracker: (source: TrackerSource) =>
				pending.get(source)?.promise ?? Promise.reject(new Error("unknown")),
		},
	};
}

function setup(
	sources: TrackerSource[],
	overrides: Partial<LiveSearchDeps> = {},
) {
	const trackers = fakeTrackers(sources);
	const upserted: string[] = [];
	const searchLive = createLiveSearch({
		normalizeTitle: (q) => q,
		searchLocal: async () => [],
		upsertFromTracker: async (results) => {
			upserted.push(...results.map((r) => r.torrentId));
		},
		loadImageKeys: async () => new Map(),
		publicUrl: (key) => key,
		enqueueCoverFetch: () => {},
		...trackers.deps,
		...overrides,
	});
	return { searchLive, upserted, answer: trackers.answer };
}

const statuses = (snapshot: LiveSearchSnapshot | undefined | void) =>
	snapshot
		? Object.fromEntries(snapshot.sources.map((s) => [s.source, s.status]))
		: null;
const ids = (snapshot: LiveSearchSnapshot | undefined | void) =>
	snapshot ? snapshot.results.map((r) => r.torrentId) : null;

describe("catalog.searchLive", () => {
	test("shows each tracker's results as soon as it answers", async () => {
		const { searchLive, answer } = setup(["rutracker", "kinozal", "rutor"]);
		const stream = searchLive("film", {});

		const first = await stream.next();
		expect(statuses(first.value)).toEqual({
			rutracker: "searching",
			kinozal: "searching",
			rutor: "searching",
		});

		answer("rutor", found(hit("rutor:1")));
		const second = await stream.next();
		expect(statuses(second.value)).toEqual({
			rutracker: "searching",
			kinozal: "searching",
			rutor: "done",
		});
		expect(ids(second.value)).toEqual(["rutor:1"]);

		answer("rutracker", found(hit("rutracker:1", { resolution: "4K" })));
		const third = await stream.next();
		expect(ids(third.value)).toEqual(["rutracker:1", "rutor:1"]);

		answer("kinozal", found());
		const last = await stream.next();
		expect(last.value?.sources).toEqual([
			{ source: "rutracker", status: "done", found: 1 },
			{ source: "kinozal", status: "done", found: 0 },
			{ source: "rutor", status: "done", found: 1 },
		]);
		expect((await stream.next()).done).toBe(true);
	});

	test("shows cached rows at once; a tracker's answer replaces its own", async () => {
		const { searchLive, answer } = setup(["rutracker", "rutor"], {
			searchLocal: async () => [
				cachedHit("rutracker:old"),
				cachedHit("rutor:old"),
				cachedHit("kinozal:disabled"),
			],
		});
		const stream = searchLive("film", {});

		expect(ids((await stream.next()).value)).toEqual([
			"rutracker:old",
			"rutor:old",
		]);

		answer("rutor", found(hit("rutor:new")));
		expect(ids((await stream.next()).value)?.toSorted()).toEqual([
			"rutor:new",
			"rutracker:old",
		]);
		await stream.return(undefined);
	});

	test("one tracker failing keeps the others and says why", async () => {
		const { searchLive, answer } = setup(["rutracker", "rutor"], {
			searchLocal: async () => [cachedHit("rutracker:old")],
		});
		answer("rutracker", timeout("rutracker"));
		answer("rutor", found(hit("rutor:1", { seeds: 100 })));

		const snapshots = await Array.fromAsync(searchLive("film", {}));

		const last = snapshots.at(-1);
		expect(last?.sources).toEqual([
			{
				source: "rutracker",
				status: "failed",
				code: "timeout",
				message: "timeout",
			},
			{ source: "rutor", status: "done", found: 1 },
		]);
		expect(ids(last)).toEqual(["rutor:1", "rutracker:old"]);
	});

	test("every tracker failing ends the stream with cached rows", async () => {
		const { searchLive, answer } = setup(["rutracker", "rutor"], {
			searchLocal: async () => [cachedHit("rutracker:old")],
		});
		answer("rutracker", timeout("rutracker"));
		answer("rutor", timeout("rutor"));

		const snapshots = await Array.fromAsync(searchLive("film", {}));

		expect(statuses(snapshots.at(-1))).toEqual({
			rutracker: "failed",
			rutor: "failed",
		});
		expect(ids(snapshots.at(-1))).toEqual(["rutracker:old"]);
	});

	test("no enabled trackers: one snapshot with the whole cache", async () => {
		const { searchLive } = setup([], {
			searchLocal: async () => [cachedHit("kinozal:1")],
		});

		const snapshots = await Array.fromAsync(searchLive("film", {}));

		expect(snapshots).toHaveLength(1);
		expect(snapshots[0]?.sources).toEqual([]);
		expect(ids(snapshots[0])).toEqual(["kinozal:1"]);
	});

	test("answers that are already there come in the first snapshot", async () => {
		const { searchLive, answer } = setup(["rutor"]);
		answer("rutor", found(hit("rutor:1")));

		const snapshots = await Array.fromAsync(searchLive("film", {}));

		expect(snapshots.map(statuses)).toEqual([{ rutor: "done" }]);
	});

	test("a tracker whose results can't be stored counts as failed", async () => {
		const { searchLive, answer } = setup(["rutor"], {
			upsertFromTracker: async () => {
				throw new Error("db is down");
			},
		});
		answer("rutor", found(hit("rutor:1")));

		const snapshots = await Array.fromAsync(searchLive("film", {}));

		expect(statuses(snapshots.at(-1))).toEqual({ rutor: "failed" });
	});

	test("aborting ends the stream; the running search still fills the cache", async () => {
		const { searchLive, answer, upserted } = setup(["rutor"]);
		const abort = new AbortController();
		const stream = searchLive("film", {}, { signal: abort.signal });
		await stream.next();

		const next = stream.next();
		abort.abort();
		expect((await next).done).toBe(true);

		answer("rutor", found(hit("rutor:1")));
		await Bun.sleep(1);
		expect(upserted).toEqual(["rutor:1"]);
	});

	test("asks failed trackers again on a retry", async () => {
		const asked: boolean[] = [];
		const { searchLive } = setup(["rutor"], {
			searchTracker: async (_source, _query, _options, { retryFailed }) => {
				asked.push(retryFailed);
				return found();
			},
		});

		await Array.fromAsync(searchLive("film", {}));
		await Array.fromAsync(searchLive("film", {}, { retryFailed: true }));

		expect(asked).toEqual([false, true]);
	});
});
