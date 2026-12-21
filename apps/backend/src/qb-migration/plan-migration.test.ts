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
	toQbItem,
} from "./plan-migration";
import type { QbittorrentTorrent, QbittorrentTorrentFile } from "./qb.types";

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

function qbTorrent(
	overrides: Partial<QbittorrentTorrent> = {},
): QbittorrentTorrent {
	return {
		added_on: 1_700_000_000,
		amount_left: 0,
		auto_tmm: false,
		availability: 1,
		category: "",
		completed: 0,
		completion_on: 0,
		content_path: "/data/torrents/Movie.2024.mkv",
		dl_limit: -1,
		dlspeed: 0,
		downloaded: 0,
		downloaded_session: 0,
		eta: 0,
		f_l_piece_prio: false,
		force_start: false,
		hash: "aa".repeat(20),
		last_activity: 0,
		magnet_uri: "",
		max_ratio: -1,
		max_seeding_time: -1,
		name: "Some.Movie.2024",
		num_complete: 0,
		num_incomplete: 0,
		num_leechs: 0,
		num_seeds: 0,
		priority: 0,
		progress: 1,
		ratio: 0,
		ratio_limit: -1,
		save_path: "/data/torrents",
		seeding_time: 0,
		seeding_time_limit: -1,
		seen_complete: 0,
		seq_dl: false,
		size: 1000,
		state: "pausedUP",
		super_seeding: false,
		tags: "",
		time_active: 0,
		total_size: 1000,
		tracker: "",
		up_limit: -1,
		uploaded: 0,
		uploaded_session: 0,
		upspeed: 0,
		...overrides,
	};
}

function qbFile(
	overrides: Partial<QbittorrentTorrentFile> = {},
): QbittorrentTorrentFile {
	return {
		index: 0,
		name: "Movie.2024.mkv",
		size: 1000,
		progress: 1,
		priority: 1,
		piece_range: [0, 0],
		availability: 1,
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

describe("toQbItem", () => {
	test("a single file nested in a folder is not multi-file", () => {
		const torrent = qbTorrent({
			content_path: "/data/torrents/Show.S01/file.mkv",
		});
		const files = [qbFile({ index: 0, name: "Show.S01/file.mkv" })];
		expect(toQbItem(torrent, files).isMultiFile).toBe(false);
	});

	test("a plain single file is not multi-file", () => {
		const torrent = qbTorrent({
			content_path: "/data/torrents/Movie.2024.mkv",
		});
		const files = [qbFile({ index: 0, name: "Movie.2024.mkv" })];
		expect(toQbItem(torrent, files).isMultiFile).toBe(false);
	});

	test("more than one file is multi-file", () => {
		const torrent = qbTorrent({ content_path: "/data/torrents/Show.S01" });
		const files = [
			qbFile({ index: 0, name: "Show.S01/e01.mkv" }),
			qbFile({ index: 1, name: "Show.S01/e02.mkv" }),
		];
		expect(toQbItem(torrent, files).isMultiFile).toBe(true);
	});

	test("priority-0 files become skippedFiles, keyed by index", () => {
		const torrent = qbTorrent();
		const files = [
			qbFile({ index: 0, priority: 1 }),
			qbFile({ index: 1, priority: 0 }),
			qbFile({ index: 2, priority: 1 }),
		];
		const item = toQbItem(torrent, files);
		expect(item.skippedFiles).toEqual([1]);
		expect(item.fileCount).toBe(3);
		expect(onlyFilesFor(item)).toEqual([0, 2]);
	});
});

describe("toQbItem + planMigration: outputFolder", () => {
	const mappings: PathMapping[] = [
		{ from: "/data/torrents", to: "/downloads" },
	];

	test("a single file nested in a folder maps outputFolder to the mapped dirname, not the folder itself", () => {
		const torrent = qbTorrent({
			content_path: "/data/torrents/Show.S01/file.mkv",
		});
		const files = [qbFile({ index: 0, name: "Show.S01/file.mkv" })];
		const [planned] = planMigration(
			[toQbItem(torrent, files)],
			mappings,
			new Set(),
		);
		expect(planned?.outputFolder).toBe("/downloads/Show.S01");
	});

	test("a multi-file torrent maps outputFolder to the mapped content path", () => {
		const torrent = qbTorrent({ content_path: "/data/torrents/Show.S01" });
		const files = [
			qbFile({ index: 0, name: "Show.S01/e01.mkv" }),
			qbFile({ index: 1, name: "Show.S01/e02.mkv" }),
		];
		const [planned] = planMigration(
			[toQbItem(torrent, files)],
			mappings,
			new Set(),
		);
		expect(planned?.outputFolder).toBe("/downloads/Show.S01");
	});

	test("a plain single file maps outputFolder to the mapped dirname", () => {
		const torrent = qbTorrent({
			content_path: "/data/torrents/Movie.2024.mkv",
		});
		const files = [qbFile({ index: 0, name: "Movie.2024.mkv" })];
		const [planned] = planMigration(
			[toQbItem(torrent, files)],
			mappings,
			new Set(),
		);
		expect(planned?.outputFolder).toBe("/downloads");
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
