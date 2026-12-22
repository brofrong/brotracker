import { describe, expect, test } from "bun:test";

import {
	DEFAULT_DOWNLOADS_CONFIG,
	seriesPathFor,
} from "../../settings/downloads-config";
import { createReplaceTorrent, ReplaceTorrentError } from "./replace-torrent";

describe("replaceTorrent", () => {
	test("removes the existing torrent keeping files then re-adds into its save path", async () => {
		const calls: string[] = [];
		const bytes = new Uint8Array([9, 9, 9]);
		const replace = createReplaceTorrent({
			listTorrents: async () => [
				{ hash: "oldhash", savePath: "/data/tv/Show", topicId: "rutracker:55" },
			],
			removeKeepFiles: async (hash) => {
				calls.push(`remove:${hash}`);
			},
			addTorrent: async (file, target, topicId) => {
				calls.push(`add:${JSON.stringify(target)}:${file.length}:${topicId}`);
			},
			seriesFolder: async () => "/data/tv",
		});

		await replace({ topicId: "rutracker:55", torrentBytes: bytes });

		expect(calls).toEqual([
			"remove:oldhash",
			`add:${JSON.stringify({ outputFolder: "/data/tv/Show" })}:3:rutracker:55`,
		]);
	});

	test("adds into the default series preset when no existing torrent matches the topic", async () => {
		const calls: string[] = [];
		const replace = createReplaceTorrent({
			listTorrents: async () => [],
			removeKeepFiles: async (hash) => {
				calls.push(`remove:${hash}`);
			},
			addTorrent: async (_file, target, topicId) => {
				calls.push(`add:${JSON.stringify(target)}:${topicId}`);
			},
			seriesFolder: async () => "/data/series",
		});

		await replace({
			topicId: "rutracker:1",
			torrentBytes: new Uint8Array([1]),
		});

		expect(calls).toEqual([
			`add:${JSON.stringify({ presetKind: "tv" })}:rutracker:1`,
		]);
	});

	test("fails when series downloads are not configured", async () => {
		const replace = createReplaceTorrent({
			listTorrents: async () => [],
			removeKeepFiles: async () => {},
			addTorrent: async () => {},
			seriesFolder: async () => null,
		});

		await expect(
			replace({ topicId: "rutracker:1", torrentBytes: new Uint8Array([1]) }),
		).rejects.toBeInstanceOf(ReplaceTorrentError);
	});

	test("no tv preset in the downloads config: refuses instead of re-adding into another preset's folder", async () => {
		const calls: string[] = [];
		const replace = createReplaceTorrent({
			listTorrents: async () => [
				{ hash: "film", savePath: "/data/films", topicId: "rutracker:1" },
			],
			removeKeepFiles: async (hash) => {
				calls.push(`remove:${hash}`);
			},
			addTorrent: async () => {
				calls.push("add");
			},
			seriesFolder: async () =>
				seriesPathFor("/data", {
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
				}),
		});

		await expect(
			replace({ topicId: "rutracker:1", torrentBytes: new Uint8Array([1]) }),
		).rejects.toBeInstanceOf(ReplaceTorrentError);
		expect(calls).toEqual([]);
	});
});
