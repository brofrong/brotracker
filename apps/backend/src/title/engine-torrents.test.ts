import { describe, expect, test } from "bun:test";

import type { LiveTorrent } from "../engine/engine.types";
import {
	EngineRequestError,
	EngineUnavailableError,
} from "../engine/engine.types";
import {
	createListEngineTorrents,
	createListTopicTorrents,
} from "./engine-torrents";

function liveTorrent(overrides: Partial<LiveTorrent> = {}): LiveTorrent {
	return {
		id: "abc123",
		name: "Some.Torrent",
		progress: 0.5,
		size: 1000,
		downloadedBytes: 500,
		sessionUploadedBytes: 0,
		downloadSpeed: 10,
		uploadSpeed: 0,
		etaSeconds: 42,
		addedOn: 0,
		savePath: "/downloads/tv/Some.Torrent",
		stateKind: "downloading",
		stateLabel: "Loading",
		topicId: "rutracker:123",
		error: null,
		folderPresetId: null,
		tracker: "rutracker",
		...overrides,
	};
}

describe("createListTopicTorrents", () => {
	test("maps live torrents to TopicLiveTorrent, carrying the native topicId", async () => {
		const listTopicTorrents = createListTopicTorrents({
			listTorrents: async () => [liveTorrent()],
		});

		await expect(listTopicTorrents()).resolves.toEqual([
			{
				hash: "abc123",
				progress: 0.5,
				stateKind: "downloading",
				stateLabel: "Loading",
				downloadSpeed: 10,
				etaSeconds: 42,
				topicId: "rutracker:123",
			},
		]);
	});

	test("returns [] when the engine is unavailable so the backend keeps serving", async () => {
		const listTopicTorrents = createListTopicTorrents({
			listTorrents: async () => {
				throw new EngineUnavailableError();
			},
		});

		await expect(listTopicTorrents()).resolves.toEqual([]);
	});

	test("rethrows any other engine error", async () => {
		const listTopicTorrents = createListTopicTorrents({
			listTorrents: async () => {
				throw new EngineRequestError(500, "boom");
			},
		});

		await expect(listTopicTorrents()).rejects.toThrow(EngineRequestError);
	});
});

describe("createListEngineTorrents", () => {
	test("maps live torrents to EngineTorrentSummary", async () => {
		const listEngineTorrents = createListEngineTorrents({
			listTorrents: async () => [liveTorrent()],
		});

		await expect(listEngineTorrents()).resolves.toEqual([
			{
				hash: "abc123",
				name: "Some.Torrent",
				savePath: "/downloads/tv/Some.Torrent",
				topicId: "rutracker:123",
				size: 1000,
			},
		]);
	});

	test("returns [] when the engine is unavailable so the backend keeps serving", async () => {
		const listEngineTorrents = createListEngineTorrents({
			listTorrents: async () => {
				throw new EngineUnavailableError();
			},
		});

		await expect(listEngineTorrents()).resolves.toEqual([]);
	});

	test("rethrows any other engine error", async () => {
		const listEngineTorrents = createListEngineTorrents({
			listTorrents: async () => {
				throw new EngineRequestError(500, "boom");
			},
		});

		await expect(listEngineTorrents()).rejects.toThrow(EngineRequestError);
	});
});
