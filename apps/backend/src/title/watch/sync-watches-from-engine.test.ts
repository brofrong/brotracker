import { describe, expect, test } from "bun:test";

import {
	DEFAULT_DOWNLOADS_CONFIG,
	type DownloadsConfig,
	seriesPathFor,
} from "../../settings/downloads-config";
import type { TitleWatchRecord } from "./check-topic-now";
import { syncWatchesFromEngine } from "./sync-watches-from-engine";

describe("syncWatchesFromEngine", () => {
	test("upserts tracking watches for seriesPath torrents with a topic id", async () => {
		const store = new Map<string, TitleWatchRecord>();

		const result = await syncWatchesFromEngine({
			listTorrents: async () => [
				{
					hash: "h1",
					name: "Show S01",
					savePath: "/data/tv/Show",
					topicId: "rutracker:100",
					size: 1000,
				},
				{
					hash: "h2",
					name: "Movie",
					savePath: "/data/films",
					topicId: "rutracker:200",
					size: 2000,
				},
			],
			getSeriesPath: async () => "/data/tv",
			loadWatch: async (topicUrl) => store.get(topicUrl) ?? null,
			saveWatch: async (record) => {
				// upsert on id, like the real repository
				for (const [key, value] of store) {
					if (value.id === record.id) {
						store.delete(key);
					}
				}
				store.set(record.topicUrl ?? record.id, record);
			},
			isCompletePack: () => false,
			now: () => "2026-08-02T13:00:00.000Z",
		});

		expect(result.upserted).toBe(1);
		const topicUrl = "https://rutracker.org/forum/viewtopic.php?t=100";
		expect(store.get(topicUrl)).toMatchObject({
			topicUrl,
			watch: "tracking",
			source: "auto-qb",
			kind: "tv",
			qbHash: "h1",
			size: 1000,
			waitingOutcome: null,
			createdAt: "2026-08-02T13:00:00.000Z",
		});
		expect(store.get(topicUrl)?.id).toMatch(/^[0-9a-f-]{36}$/u);
		expect(store.has("https://rutracker.org/forum/viewtopic.php?t=200")).toBe(
			false,
		);
	});

	test("no tv preset: the series path is null, nothing is upserted and the films folder is not treated as series", async () => {
		const noTvPreset: DownloadsConfig = {
			...DEFAULT_DOWNLOADS_CONFIG,
			presets: [
				{
					id: "films",
					name: "Фильмы",
					relativePath: "films",
					kind: "films",
					subfolderTemplate: "",
				},
			],
		};
		const saved: TitleWatchRecord[] = [];
		let listed = false;

		const result = await syncWatchesFromEngine({
			listTorrents: async () => {
				listed = true;
				return [
					{
						hash: "h1",
						name: "Movie",
						savePath: "/data/films",
						topicId: "rutracker:300",
						size: 1000,
					},
				];
			},
			getSeriesPath: async () => seriesPathFor("/data", noTvPreset),
			loadWatch: async () => null,
			saveWatch: async (record) => {
				saved.push(record);
			},
			isCompletePack: () => false,
			now: () => "2026-08-02T13:00:00.000Z",
		});

		expect(result).toEqual({ upserted: 0 });
		expect(saved).toEqual([]);
		expect(listed).toBe(false);
	});

	test("ignores torrents outside the series folder even with a topic id", async () => {
		const store = new Map<string, TitleWatchRecord>();

		const result = await syncWatchesFromEngine({
			listTorrents: async () => [
				{
					hash: "h1",
					name: "Movie",
					savePath: "/data/films",
					topicId: "rutracker:300",
					size: 1000,
				},
			],
			getSeriesPath: async () => "/data/tv",
			loadWatch: async (topicUrl) => store.get(topicUrl) ?? null,
			saveWatch: async (record) => {
				store.set(record.topicUrl ?? record.id, record);
			},
			isCompletePack: () => false,
			now: () => "2026-08-02T13:00:00.000Z",
		});

		expect(result.upserted).toBe(0);
		expect(store.size).toBe(0);
	});

	test("does not flip paused watches back to tracking", async () => {
		const topicUrl = "https://rutracker.org/forum/viewtopic.php?t=100";
		const store = new Map<string, TitleWatchRecord>([
			[
				topicUrl,
				{
					id: "watch-1",
					topicUrl,
					titleId: null,
					kind: "tv",
					watch: "paused",
					source: "manual",
					season: null,
					titleName: null,
					poster: null,
					year: null,
					size: 1000,
					registeredAt: null,
					contentHash: null,
					qbHash: "old",
					lastCheckedAt: null,
					lastChangedAt: null,
					lastError: null,
					waitingOutcome: null,
					waitingOutcomeDetail: null,
					createdAt: "2026-08-01T00:00:00.000Z",
				},
			],
		]);

		await syncWatchesFromEngine({
			listTorrents: async () => [
				{
					hash: "newhash",
					name: "Show",
					savePath: "/data/tv",
					topicId: "rutracker:100",
					size: 1000,
				},
			],
			getSeriesPath: async () => "/data/tv",
			loadWatch: async (url) => store.get(url) ?? null,
			saveWatch: async (record) => {
				for (const [key, value] of store) {
					if (value.id === record.id) {
						store.delete(key);
					}
				}
				store.set(record.topicUrl ?? record.id, record);
			},
			isCompletePack: () => false,
			now: () => "2026-08-02T13:00:00.000Z",
		});

		expect(store.get(topicUrl)?.watch).toBe("paused");
		expect(store.get(topicUrl)?.qbHash).toBe("newhash");
	});

	test("skips complete packs for new auto-follows", async () => {
		const store = new Map<string, TitleWatchRecord>();

		const result = await syncWatchesFromEngine({
			listTorrents: async () => [
				{
					hash: "h1",
					name: "Show 10 из 10",
					savePath: "/data/tv",
					topicId: "rutracker:100",
					size: 1000,
				},
			],
			getSeriesPath: async () => "/data/tv",
			loadWatch: async (url) => store.get(url) ?? null,
			saveWatch: async (record) => {
				store.set(record.topicUrl ?? record.id, record);
			},
			isCompletePack: (name) => name.includes("10 из 10"),
			now: () => "2026-08-02T13:00:00.000Z",
		});

		expect(result.upserted).toBe(0);
		expect(store.size).toBe(0);
	});

	test("flips a tracking watch to completed once the name reports a full pack", async () => {
		const topicUrl = "https://rutracker.org/forum/viewtopic.php?t=100";
		const store = new Map<string, TitleWatchRecord>([
			[
				topicUrl,
				{
					id: "watch-2",
					topicUrl,
					titleId: "tmdb:tv:1",
					kind: "tv",
					watch: "tracking",
					source: "auto-qb",
					season: null,
					titleName: null,
					poster: null,
					year: null,
					size: 1000,
					registeredAt: null,
					contentHash: null,
					qbHash: "h1",
					lastCheckedAt: null,
					lastChangedAt: null,
					lastError: null,
					waitingOutcome: null,
					waitingOutcomeDetail: null,
					createdAt: "2026-08-01T00:00:00.000Z",
				},
			],
		]);

		await syncWatchesFromEngine({
			listTorrents: async () => [
				{
					hash: "h1",
					name: "Show 10 из 10",
					savePath: "/data/tv",
					topicId: "rutracker:100",
					size: 1000,
				},
			],
			getSeriesPath: async () => "/data/tv",
			loadWatch: async (url) => store.get(url) ?? null,
			saveWatch: async (record) => {
				for (const [key, value] of store) {
					if (value.id === record.id) {
						store.delete(key);
					}
				}
				store.set(record.topicUrl ?? record.id, record);
			},
			isCompletePack: (name) => name.includes("10 из 10"),
			now: () => "2026-08-02T13:00:00.000Z",
		});

		expect(store.get(topicUrl)?.watch).toBe("completed");
	});

	test("records a completed feed event when a tracking watch finishes", async () => {
		const topicUrl = "https://rutracker.org/forum/viewtopic.php?t=100";
		const store = new Map<string, TitleWatchRecord>([
			[
				topicUrl,
				{
					id: "watch-3",
					topicUrl,
					titleId: "tmdb:tv:1",
					kind: "tv",
					watch: "tracking",
					source: "auto-qb",
					season: null,
					titleName: null,
					poster: null,
					year: null,
					size: 1000,
					registeredAt: null,
					contentHash: null,
					qbHash: "h1",
					lastCheckedAt: null,
					lastChangedAt: null,
					lastError: null,
					waitingOutcome: null,
					waitingOutcomeDetail: null,
					createdAt: "2026-08-01T00:00:00.000Z",
				},
			],
		]);
		const events: Array<{ kind: string; titleId: string | null }> = [];

		await syncWatchesFromEngine({
			listTorrents: async () => [
				{
					hash: "h1",
					name: "Show 10 из 10",
					savePath: "/data/tv",
					topicId: "rutracker:100",
					size: 1000,
				},
			],
			getSeriesPath: async () => "/data/tv",
			loadWatch: async (url) => store.get(url) ?? null,
			saveWatch: async (record) => {
				for (const [key, value] of store) {
					if (value.id === record.id) {
						store.delete(key);
					}
				}
				store.set(record.topicUrl ?? record.id, record);
			},
			isCompletePack: (name) => name.includes("10 из 10"),
			now: () => "2026-08-02T13:00:00.000Z",
			recordEvent: async (event) => {
				events.push({ kind: event.kind, titleId: event.titleId });
			},
		});

		expect(events).toEqual([{ kind: "completed", titleId: "tmdb:tv:1" }]);
	});

	test("leaves an incomplete tracking watch alone", async () => {
		const topicUrl = "https://rutracker.org/forum/viewtopic.php?t=100";
		const store = new Map<string, TitleWatchRecord>([
			[
				topicUrl,
				{
					id: "watch-4",
					topicUrl,
					titleId: "tmdb:tv:1",
					kind: "tv",
					watch: "tracking",
					source: "auto-qb",
					season: null,
					titleName: null,
					poster: null,
					year: null,
					size: 1000,
					registeredAt: null,
					contentHash: null,
					qbHash: "h1",
					lastCheckedAt: null,
					lastChangedAt: null,
					lastError: null,
					waitingOutcome: null,
					waitingOutcomeDetail: null,
					createdAt: "2026-08-01T00:00:00.000Z",
				},
			],
		]);

		await syncWatchesFromEngine({
			listTorrents: async () => [
				{
					hash: "h1",
					name: "Show 1-8 из 10",
					savePath: "/data/tv",
					topicId: "rutracker:100",
					size: 1000,
				},
			],
			getSeriesPath: async () => "/data/tv",
			loadWatch: async (url) => store.get(url) ?? null,
			saveWatch: async (record) => {
				for (const [key, value] of store) {
					if (value.id === record.id) {
						store.delete(key);
					}
				}
				store.set(record.topicUrl ?? record.id, record);
			},
			isCompletePack: (name) => name.includes("10 из 10"),
			now: () => "2026-08-02T13:00:00.000Z",
		});

		expect(store.get(topicUrl)?.watch).toBe("tracking");
	});
});
