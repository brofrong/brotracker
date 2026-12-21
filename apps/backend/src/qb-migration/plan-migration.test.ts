import { describe, expect, test } from "bun:test";

import { formatTorrentId } from "@brotracker/rutracker-ts/tracker/torrent-id";

import { DEFAULT_DOWNLOADS_CONFIG } from "../settings/downloads-config";
import {
	defaultMappings,
	mapPath,
	onlyFilesFor,
	type PathMapping,
	planMigration,
	type QbItem,
} from "./plan-migration";

function qbItem(overrides: Partial<QbItem> = {}): QbItem {
	return {
		hash: "aa".repeat(20),
		name: "Some.Movie.2024",
		savePath: "/data/torrents/Films",
		contentPath: "/data/torrents/Films/Some.Movie.2024",
		isMultiFile: false,
		addedOn: 1_700_000_000,
		tags: "",
		skippedFiles: [],
		fileCount: 1,
		...overrides,
	};
}

describe("mapPath", () => {
	const mappings: PathMapping[] = [
		{ from: "/data/torrents", to: "/downloads" },
		{ from: "/data/torrents/Films", to: "/downloads/films" },
	];

	test("the longest matching prefix wins", () => {
		expect(mapPath("/data/torrents/Films/X", mappings)).toBe(
			"/downloads/films/X",
		);
	});

	test("compares by path segment, not by character prefix", () => {
		expect(mapPath("/data/torrentsX/a", mappings)).toBeNull();
	});

	test("ignores a trailing slash on `from`", () => {
		expect(
			mapPath("/data/torrents/Films/X", [
				{ from: "/data/torrents/Films/", to: "/downloads/films" },
			]),
		).toBe("/downloads/films/X");
	});

	test("returns null when unmapped", () => {
		expect(mapPath("/elsewhere/x", mappings)).toBeNull();
	});

	test("a single prefix mapping covers several subfolders", () => {
		const single: PathMapping[] = [{ from: "/tor", to: "/downloads" }];
		expect(mapPath("/tor/movies/A", single)).toBe("/downloads/movies/A");
		expect(mapPath("/tor/tv/B", single)).toBe("/downloads/tv/B");
		expect(mapPath("/tor/downloads/C", single)).toBe("/downloads/downloads/C");
	});
});

describe("defaultMappings", () => {
	test("maps filmsPath to the films preset and seriesPath to the tv preset", () => {
		const mappings = defaultMappings(
			{ filmsPath: "/tor/movies", seriesPath: "/tor/tv" },
			"/downloads",
			DEFAULT_DOWNLOADS_CONFIG,
		);
		expect(mappings).toEqual([
			{ from: "/tor/movies", to: "/downloads/films" },
			{ from: "/tor/tv", to: "/downloads/series" },
		]);
	});

	test("skips an empty qB path", () => {
		const mappings = defaultMappings(
			{ filmsPath: "/tor/movies", seriesPath: "" },
			"/downloads",
			DEFAULT_DOWNLOADS_CONFIG,
		);
		expect(mappings).toEqual([{ from: "/tor/movies", to: "/downloads/films" }]);
	});
});

describe("onlyFilesFor", () => {
	test("skipped file 1 of 3 -> onlyFiles [0, 2]", () => {
		expect(onlyFilesFor({ skippedFiles: [1], fileCount: 3 })).toEqual([0, 2]);
	});

	test("nothing skipped -> undefined", () => {
		expect(onlyFilesFor({ skippedFiles: [], fileCount: 3 })).toBeUndefined();
	});
});

describe("planMigration", () => {
	const mappings: PathMapping[] = [
		{ from: "/data/torrents", to: "/downloads" },
	];

	test("multi-file torrent: outputFolder is the mapped contentPath", () => {
		const item = qbItem({
			hash: "bb".repeat(20),
			contentPath: "/data/torrents/Show.S01",
			isMultiFile: true,
		});
		const [planned] = planMigration([item], mappings, new Set());
		expect(planned?.status).toBe("ready");
		expect(planned?.outputFolder).toBe("/downloads/Show.S01");
		expect(planned?.checkPath).toBe("/downloads/Show.S01");
	});

	test("single-file torrent: outputFolder is the mapped dirname", () => {
		const item = qbItem({
			hash: "cc".repeat(20),
			contentPath: "/data/torrents/Movie.2024.mkv",
			isMultiFile: false,
		});
		const [planned] = planMigration([item], mappings, new Set());
		expect(planned?.status).toBe("ready");
		expect(planned?.outputFolder).toBe("/downloads");
		expect(planned?.checkPath).toBe("/downloads/Movie.2024.mkv");
	});

	test("reads topicId from the brotracker topic tag", () => {
		const item = qbItem({ tags: "brotracker:topic:12345" });
		const [planned] = planMigration([item], mappings, new Set());
		expect(planned?.topicId).toBe(formatTorrentId("rutracker", "12345"));
	});

	test("a hash already in the engine is already_in_engine", () => {
		const hash = "dd".repeat(20);
		const item = qbItem({ hash });
		const [planned] = planMigration(
			[item],
			mappings,
			new Set([hash.toLowerCase()]),
		);
		expect(planned?.status).toBe("already_in_engine");
		expect(planned?.outputFolder).toBeNull();
	});

	test("already_in_engine compares hashes case-insensitively", () => {
		const hash = "EE".repeat(20);
		const item = qbItem({ hash });
		const [planned] = planMigration(
			[item],
			mappings,
			new Set([hash.toLowerCase()]),
		);
		expect(planned?.status).toBe("already_in_engine");
	});

	test("an unmapped save path is no_mapping", () => {
		const item = qbItem({ contentPath: "/elsewhere/Movie.2024.mkv" });
		const [planned] = planMigration([item], mappings, new Set());
		expect(planned?.status).toBe("no_mapping");
		expect(planned?.outputFolder).toBeNull();
		expect(planned?.checkPath).toBeNull();
	});
});
