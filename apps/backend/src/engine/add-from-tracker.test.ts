import { describe, expect, test } from "bun:test";

import {
	AddFromTrackerGatewayError,
	AddFromTrackerPreconditionError,
	createAddFromTracker,
	isAllowedRutrackerTorrentUrl,
	isAllowedTrackerTorrentUrl,
} from "./add-from-tracker";
import { EngineRequestError, EngineUnavailableError } from "./engine.types";

describe("isAllowedRutrackerTorrentUrl", () => {
	test("accepts https RuTracker dl.php with numeric topic id", () => {
		expect(
			isAllowedRutrackerTorrentUrl(
				"https://rutracker.org/forum/dl.php?t=12345",
			),
		).toBe(true);
	});

	test("rejects non-RuTracker hosts and odd paths", () => {
		expect(
			isAllowedRutrackerTorrentUrl("https://evil.example/forum/dl.php?t=1"),
		).toBe(false);
		expect(
			isAllowedRutrackerTorrentUrl("http://rutracker.org/forum/dl.php?t=1"),
		).toBe(false);
		expect(
			isAllowedRutrackerTorrentUrl(
				"https://rutracker.org/forum/viewtopic.php?t=1",
			),
		).toBe(false);
	});
});

describe("isAllowedTrackerTorrentUrl", () => {
	test("accepts kinozal download URL on every official mirror", () => {
		expect(
			isAllowedTrackerTorrentUrl("https://dl.kinozal.me/download.php?id=12345"),
		).toBe(true);
		expect(
			isAllowedTrackerTorrentUrl(
				"https://dl.kinozal.guru/download.php?id=2021740",
			),
		).toBe(true);
		expect(
			isAllowedTrackerTorrentUrl("https://dl.kinozal.tv/download.php?id=1"),
		).toBe(true);
	});

	test("rejects non-tracker download hosts", () => {
		expect(
			isAllowedTrackerTorrentUrl("https://evil.example/download.php?id=1"),
		).toBe(false);
		expect(
			isAllowedTrackerTorrentUrl("http://dl.kinozal.me/download.php?id=1"),
		).toBe(false);
	});
});

describe("isAllowedTrackerTorrentUrl rutor", () => {
	test("allows RuTor downloads only from its download host", () => {
		expect(isAllowedTrackerTorrentUrl("https://d.rutor.info/download/1")).toBe(
			true,
		);
		expect(isAllowedTrackerTorrentUrl("https://rutor.info/download/1")).toBe(
			false,
		);
		expect(isAllowedTrackerTorrentUrl("https://evil.test/download/1")).toBe(
			false,
		);
	});
});

describe("addFromTracker", () => {
	test("rejects disallowed torrent URLs before calling adapters", async () => {
		const addFromTracker = createAddFromTracker({
			fetchTorrentFile: async () => {
				throw new Error("should not fetch");
			},
			addTorrent: async () => {
				throw new Error("should not add");
			},
		});

		await expect(
			addFromTracker("https://evil.example/x", "films", null),
		).rejects.toBeInstanceOf(AddFromTrackerPreconditionError);
	});

	test("downloads from tracker and adds via engine with films preset and topicId", async () => {
		const calls: string[] = [];
		const bytes = new Uint8Array([1, 2, 3]);
		const addFromTracker = createAddFromTracker({
			fetchTorrentFile: async (url) => {
				calls.push(`fetch:${url}`);
				return bytes;
			},
			addTorrent: async (input) => {
				const presetKind =
					"presetKind" in input.target ? input.target.presetKind : "?";
				const length =
					input.source.kind === "bytes" ? input.source.bytes.length : 0;
				calls.push(`add:${presetKind}:${input.topicId}:${length}`);
				return { infoHash: "abc" };
			},
		});

		await addFromTracker(
			"https://rutracker.org/forum/dl.php?t=99",
			"films",
			"topic-1",
		);

		expect(calls).toEqual([
			"fetch:https://rutracker.org/forum/dl.php?t=99",
			"add:films:topic-1:3",
		]);
	});

	test("downloads kinozal torrent and adds with tv preset and null topicId", async () => {
		const calls: string[] = [];
		const bytes = new Uint8Array([4, 5, 6]);
		const addFromTracker = createAddFromTracker({
			fetchTorrentFile: async (url) => {
				calls.push(`fetch:${url}`);
				return bytes;
			},
			addTorrent: async (input) => {
				const presetKind =
					"presetKind" in input.target ? input.target.presetKind : "?";
				calls.push(`add:${presetKind}:${input.topicId}`);
				return { infoHash: "def" };
			},
		});

		await addFromTracker(
			"https://dl.kinozal.me/download.php?id=77",
			"tv",
			null,
		);

		expect(calls).toEqual([
			"fetch:https://dl.kinozal.me/download.php?id=77",
			"add:tv:null",
		]);
	});

	test("maps tracker fetch failures to gateway errors", async () => {
		const addFromTracker = createAddFromTracker({
			fetchTorrentFile: async () => {
				throw new Error("tracker down");
			},
			addTorrent: async () => {
				throw new Error("should not add");
			},
		});

		await expect(
			addFromTracker("https://rutracker.org/forum/dl.php?t=1", "tv", null),
		).rejects.toBeInstanceOf(AddFromTrackerGatewayError);
	});

	test("lets EngineUnavailableError from addTorrent pass through unwrapped", async () => {
		const addFromTracker = createAddFromTracker({
			fetchTorrentFile: async () => new Uint8Array([1]),
			addTorrent: async () => {
				throw new EngineUnavailableError();
			},
		});

		await expect(
			addFromTracker("https://rutracker.org/forum/dl.php?t=1", "tv", null),
		).rejects.toBeInstanceOf(EngineUnavailableError);
	});

	test("lets EngineRequestError from addTorrent pass through unwrapped", async () => {
		const addFromTracker = createAddFromTracker({
			fetchTorrentFile: async () => new Uint8Array([1]),
			addTorrent: async () => {
				throw new EngineRequestError(502, "bad gateway");
			},
		});

		await expect(
			addFromTracker("https://rutracker.org/forum/dl.php?t=1", "tv", null),
		).rejects.toBeInstanceOf(EngineRequestError);
	});

	test("wraps unknown addTorrent failures as gateway errors", async () => {
		const addFromTracker = createAddFromTracker({
			fetchTorrentFile: async () => new Uint8Array([1]),
			addTorrent: async () => {
				throw new Error("disk full");
			},
		});

		await expect(
			addFromTracker("https://rutracker.org/forum/dl.php?t=1", "tv", null),
		).rejects.toBeInstanceOf(AddFromTrackerGatewayError);
	});
});
