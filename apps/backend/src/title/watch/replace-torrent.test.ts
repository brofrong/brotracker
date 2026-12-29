import { describe, expect, test } from "bun:test";

import {
	DEFAULT_DOWNLOADS_CONFIG,
	seriesPathFor,
} from "../../settings/downloads-config";
import { createReplaceTorrent, ReplaceTorrentError } from "./replace-torrent";

describe("replaceTorrent", () => {
	test("replaces the existing torrent in place", async () => {
		const calls: string[] = [];
		const bytes = new Uint8Array([9, 9, 9]);
		const replace = createReplaceTorrent({
			listTorrents: async () => [{ hash: "oldhash", topicId: "rutracker:55" }],
			replaceInPlace: async (hash, bytes, topicId) => {
				calls.push(`replace:${hash}:${bytes.length}:${topicId}`);
			},
			addToSeries: async (bytes, topicId) => {
				calls.push(`add:${bytes.length}:${topicId}`);
			},
			seriesFolder: async () => "/data/tv",
		});

		await replace({ topicId: "rutracker:55", torrentBytes: bytes });

		expect(calls).toEqual(["replace:oldhash:3:rutracker:55"]);
	});

	test("adds into the default series preset when no existing torrent matches the topic", async () => {
		const calls: string[] = [];
		const replace = createReplaceTorrent({
			listTorrents: async () => [],
			replaceInPlace: async (hash, bytes, topicId) => {
				calls.push(`replace:${hash}:${bytes.length}:${topicId}`);
			},
			addToSeries: async (bytes, topicId) => {
				calls.push(`add:${bytes.length}:${topicId}`);
			},
			seriesFolder: async () => "/data/series",
		});

		await replace({
			topicId: "rutracker:1",
			torrentBytes: new Uint8Array([1]),
		});

		expect(calls).toEqual(["add:1:rutracker:1"]);
	});

	test("fails when series downloads are not configured", async () => {
		const replace = createReplaceTorrent({
			listTorrents: async () => [],
			replaceInPlace: async () => {},
			addToSeries: async () => {},
			seriesFolder: async () => null,
		});

		await expect(
			replace({ topicId: "rutracker:1", torrentBytes: new Uint8Array([1]) }),
		).rejects.toBeInstanceOf(ReplaceTorrentError);
	});

	test("no tv preset in the downloads config: refuses instead of re-adding into another preset's folder", async () => {
		const calls: string[] = [];
		const replace = createReplaceTorrent({
			listTorrents: async () => [{ hash: "film", topicId: "rutracker:1" }],
			replaceInPlace: async (hash, bytes, topicId) => {
				calls.push(`replace:${hash}:${bytes.length}:${topicId}`);
			},
			addToSeries: async (bytes, topicId) => {
				calls.push(`add:${bytes.length}:${topicId}`);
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
