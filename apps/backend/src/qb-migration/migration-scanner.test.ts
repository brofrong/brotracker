import { describe, expect, test } from "bun:test";

import { createMigrationScanner } from "./migration-scanner";
import type { PathMapping } from "./plan-migration";
import type { QbittorrentTorrent, QbittorrentTorrentFile } from "./qb.types";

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

describe("createMigrationScanner", () => {
	test("builds planned items from qB torrents + files and the engine's hashes", async () => {
		const mappings: PathMapping[] = [
			{ from: "/data/torrents", to: "/downloads" },
		];
		const torrent = qbTorrent();
		const scanner = createMigrationScanner({
			getTorrents: async () => [torrent],
			getTorrentFiles: async (hash) => {
				expect(hash).toBe(torrent.hash);
				return [qbFile()];
			},
			listEngineHashes: async () => new Set(),
		});

		const items = await scanner.buildPlannedItems(mappings);

		expect(items).toHaveLength(1);
		expect(items[0]?.status).toBe("ready");
		expect(items[0]?.outputFolder).toBe("/downloads");
		expect(items[0]?.isMultiFile).toBe(false);
	});

	test("a torrent already in the engine is reported as already_in_engine", async () => {
		const mappings: PathMapping[] = [
			{ from: "/data/torrents", to: "/downloads" },
		];
		const torrent = qbTorrent({ hash: "BB".repeat(20) });
		const scanner = createMigrationScanner({
			getTorrents: async () => [torrent],
			getTorrentFiles: async () => [qbFile()],
			listEngineHashes: async () => new Set([torrent.hash.toLowerCase()]),
		});

		const items = await scanner.buildPlannedItems(mappings);

		expect(items[0]?.status).toBe("already_in_engine");
	});
});
