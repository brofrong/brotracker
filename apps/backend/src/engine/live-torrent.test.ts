import { describe, expect, test } from "bun:test";

import type { TorrentMeta } from "./engine.types";
import { toLiveTorrent } from "./live-torrent";
import type { RqbitTorrentDetails } from "./rqbit.types";

const HASH = "aa".repeat(20);
const NOW_MS = 1_700_000_000_000;

function detailsFixture(
	overrides: Partial<RqbitTorrentDetails> = {},
): RqbitTorrentDetails {
	return {
		info_hash: HASH,
		name: "Film.mkv",
		output_folder: "/downloads/films/Film",
		stats: {
			state: "live",
			file_progress: [500],
			error: null,
			progress_bytes: 500,
			uploaded_bytes: 70,
			total_bytes: 1000,
			finished: false,
			live: {
				download_speed: { mbps: 1 },
				upload_speed: { mbps: 0 },
			},
		},
		...overrides,
	};
}

describe("toLiveTorrent", () => {
	test("maps basic fields from details and stats", () => {
		const live = toLiveTorrent(detailsFixture(), null, {
			nowMs: NOW_MS,
			zeroSpeedSinceMs: null,
		});

		expect(live.id).toBe(HASH);
		expect(live.name).toBe("Film.mkv");
		expect(live.size).toBe(1000);
		expect(live.progress).toBe(0.5);
		expect(live.sessionUploadedBytes).toBe(70);
		expect(live.savePath).toBe("/downloads/films/Film");
		expect(live.downloadSpeed).toBe(1_048_576);
		expect(live.uploadSpeed).toBe(0);
		expect(live.stateKind).toBe("downloading");
		expect(live.stateLabel).toBe("Загрузка");
		expect(live.error).toBeNull();
	});

	test("falls back to info_hash for name when name is null", () => {
		const live = toLiveTorrent(detailsFixture({ name: null }), null, {
			nowMs: NOW_MS,
			zeroSpeedSinceMs: null,
		});

		expect(live.name).toBe(HASH);
	});

	test("meta = null gives topicId null and addedOn 0", () => {
		const live = toLiveTorrent(detailsFixture(), null, {
			nowMs: NOW_MS,
			zeroSpeedSinceMs: null,
		});

		expect(live.topicId).toBeNull();
		expect(live.addedOn).toBe(0);
	});

	test("meta with topicId and addedAt is mapped through", () => {
		const meta: TorrentMeta = {
			topicId: "topic-1",
			addedAt: new Date("2024-01-01T00:00:00.000Z"),
			folderPresetId: null,
		};

		const live = toLiveTorrent(detailsFixture(), meta, {
			nowMs: NOW_MS,
			zeroSpeedSinceMs: null,
		});

		expect(live.topicId).toBe("topic-1");
		expect(live.addedOn).toBe(
			Math.floor(new Date("2024-01-01T00:00:00.000Z").getTime() / 1000),
		);
	});

	test("etaSeconds is null when the torrent is finished", () => {
		const live = toLiveTorrent(
			detailsFixture({
				stats: {
					state: "live",
					file_progress: [1000],
					error: null,
					progress_bytes: 1000,
					uploaded_bytes: 0,
					total_bytes: 1000,
					finished: true,
					live: {
						download_speed: { mbps: 1 },
						upload_speed: { mbps: 0 },
					},
				},
			}),
			null,
			{ nowMs: NOW_MS, zeroSpeedSinceMs: null },
		);

		expect(live.etaSeconds).toBeNull();
		expect(live.stateKind).toBe("seeding");
	});

	test("etaSeconds is null when downloadSpeed is 0", () => {
		const live = toLiveTorrent(
			detailsFixture({
				stats: {
					state: "live",
					file_progress: [500],
					error: null,
					progress_bytes: 500,
					uploaded_bytes: 0,
					total_bytes: 1000,
					finished: false,
					live: {
						download_speed: { mbps: 0 },
						upload_speed: { mbps: 0 },
					},
				},
			}),
			null,
			{ nowMs: NOW_MS, zeroSpeedSinceMs: null },
		);

		expect(live.etaSeconds).toBeNull();
	});

	test("etaSeconds is the ceiling of remaining bytes over speed", () => {
		const live = toLiveTorrent(
			detailsFixture({
				stats: {
					state: "live",
					file_progress: [500],
					error: null,
					progress_bytes: 500,
					uploaded_bytes: 0,
					total_bytes: 1000,
					finished: false,
					live: {
						download_speed: { mbps: 1 },
						upload_speed: { mbps: 0 },
					},
				},
			}),
			null,
			{ nowMs: NOW_MS, zeroSpeedSinceMs: null },
		);

		// remaining = 500 bytes, speed = 1 MiB/s = 1_048_576 bytes/s
		expect(live.etaSeconds).toBe(1);
	});

	test("progress is 0 when total_bytes is 0", () => {
		const live = toLiveTorrent(
			detailsFixture({
				stats: {
					state: "initializing",
					file_progress: [],
					error: null,
					progress_bytes: 0,
					uploaded_bytes: 0,
					total_bytes: 0,
					finished: false,
					live: null,
				},
			}),
			null,
			{ nowMs: NOW_MS, zeroSpeedSinceMs: null },
		);

		expect(live.progress).toBe(0);
		expect(live.size).toBe(0);
		expect(live.stateKind).toBe("checking");
	});

	test("no stats at all gives metadata state and zeroed numbers", () => {
		const live = toLiveTorrent(detailsFixture({ stats: undefined }), null, {
			nowMs: NOW_MS,
			zeroSpeedSinceMs: null,
		});

		expect(live.stateKind).toBe("metadata");
		expect(live.progress).toBe(0);
		expect(live.size).toBe(0);
		expect(live.downloadSpeed).toBe(0);
		expect(live.uploadSpeed).toBe(0);
		expect(live.etaSeconds).toBeNull();
		expect(live.error).toBeNull();
	});

	test("surfaces stats.error on the error field", () => {
		const live = toLiveTorrent(
			detailsFixture({
				stats: {
					state: "error",
					file_progress: [],
					error: "disk full",
					progress_bytes: 0,
					uploaded_bytes: 0,
					total_bytes: 1000,
					finished: false,
					live: null,
				},
			}),
			null,
			{ nowMs: NOW_MS, zeroSpeedSinceMs: null },
		);

		expect(live.error).toBe("disk full");
		expect(live.stateKind).toBe("error");
	});

	test("exposes downloaded bytes, the folder preset and the tracker", () => {
		const ctx = { nowMs: NOW_MS, zeroSpeedSinceMs: null };
		const linked = toLiveTorrent(
			detailsFixture(),
			{ topicId: "rutracker:12345", addedAt: null, folderPresetId: "films" },
			ctx,
		);
		const bare = toLiveTorrent(detailsFixture(), null, ctx);

		expect(linked.downloadedBytes).toBe(500);
		expect(linked.folderPresetId).toBe("films");
		expect(linked.tracker).toBe("rutracker");
		expect(bare.folderPresetId).toBeNull();
		expect(bare.tracker).toBeNull();
	});
});
