import { describe, expect, test } from "bun:test";

import type { TopicLiveTorrent } from "./title.types";
import {
	extractTopicId,
	findTransferForTopic,
	normalizeTopicId,
	topicUrlFromId,
	topicUrlVariants,
	torrentFileUrlFromId,
} from "./topic-tag";

describe("topicUrlFromId", () => {
	test("builds RuTracker viewtopic URL", () => {
		expect(topicUrlFromId("rutracker:98765")).toBe(
			"https://rutracker.org/forum/viewtopic.php?t=98765",
		);
	});

	test("builds Kinozal details URL", () => {
		expect(topicUrlFromId("kinozal:42")).toBe(
			"https://kinozal.me/details.php?id=42",
		);
	});

	test("treats bare digits as rutracker", () => {
		expect(topicUrlFromId("123")).toBe(
			"https://rutracker.org/forum/viewtopic.php?t=123",
		);
	});
});

describe("torrentFileUrlFromId", () => {
	test("builds RuTracker dl URL", () => {
		expect(torrentFileUrlFromId("rutracker:1")).toBe(
			"https://rutracker.org/forum/dl.php?t=1",
		);
	});

	test("builds Kinozal download URL", () => {
		expect(torrentFileUrlFromId("kinozal:7")).toBe(
			"https://kinozal.me/download.php?id=7",
		);
	});
});

describe("extractTopicId", () => {
	test("reads t= from viewtopic URL as rutracker namespace", () => {
		expect(
			extractTopicId("https://rutracker.org/forum/viewtopic.php?t=98765"),
		).toBe("rutracker:98765");
	});

	test("reads t= from dl.php URL", () => {
		expect(extractTopicId("https://rutracker.org/forum/dl.php?t=42")).toBe(
			"rutracker:42",
		);
	});

	test("reads id= from kinozal details URL", () => {
		expect(extractTopicId("https://kinozal.me/details.php?id=555")).toBe(
			"kinozal:555",
		);
	});

	test("reads id= from kinozal download URL", () => {
		expect(extractTopicId("https://dl.kinozal.me/download.php?id=888")).toBe(
			"kinozal:888",
		);
	});

	test("reads id= from kinozal mirror URLs", () => {
		expect(extractTopicId("https://kinozal.guru/details.php?id=777")).toBe(
			"kinozal:777",
		);
		expect(extractTopicId("https://dl.kinozal.tv/download.php?id=999")).toBe(
			"kinozal:999",
		);
		expect(extractTopicId("https://kinozal.guru/download.php?id=998")).toBe(
			"kinozal:998",
		);
	});

	test("returns null for non-topic URL", () => {
		expect(extractTopicId("https://example.com/")).toBeNull();
	});
});

describe("normalizeTopicId", () => {
	test("turns legacy bare rutracker digits into a namespaced id", () => {
		expect(normalizeTopicId("123")).toBe("rutracker:123");
	});

	test("leaves an already-namespaced id unchanged", () => {
		expect(normalizeTopicId("kinozal:77")).toBe("kinozal:77");
	});
});

describe("findTransferForTopic", () => {
	const torrent = (
		overrides: Partial<TopicLiveTorrent> = {},
	): TopicLiveTorrent => ({
		hash: "aaa",
		progress: 0.4,
		stateKind: "downloading",
		stateLabel: "Загрузка",
		downloadSpeed: 1000,
		etaSeconds: 120,
		topicId: null,
		...overrides,
	});

	test("matches live torrent by namespaced topic id", () => {
		const transfer = findTransferForTopic("rutracker:555", [
			torrent({ hash: "aaa", topicId: "rutracker:555" }),
		]);

		expect(transfer).toEqual({
			hash: "aaa",
			progress: 0.4,
			stateKind: "downloading",
			stateLabel: "Загрузка",
			downloadSpeed: 1000,
			etaSeconds: 120,
		});
	});

	test("matches legacy bare-digit topic id when the queried id is namespaced rutracker", () => {
		const transfer = findTransferForTopic("rutracker:123", [
			torrent({ hash: "legacy", topicId: "123" }),
		]);

		expect(transfer?.hash).toBe("legacy");
	});

	test("matches when the queried id is legacy bare digits and the torrent is namespaced", () => {
		const transfer = findTransferForTopic("123", [
			torrent({ hash: "bbb", topicId: "rutracker:123" }),
		]);

		expect(transfer?.hash).toBe("bbb");
	});

	test("returns null when no torrent carries the topic id", () => {
		expect(
			findTransferForTopic("kinozal:555", [
				torrent({ hash: "ccc", topicId: null }),
			]),
		).toBeNull();
	});
});

describe("rutor topic ids", () => {
	test("round-trip between ids and urls", () => {
		expect(topicUrlFromId("rutor:987011")).toBe(
			"https://rutor.info/torrent/987011",
		);
		expect(torrentFileUrlFromId("rutor:987011")).toBe(
			"https://d.rutor.info/download/987011",
		);
		expect(extractTopicId("https://d.rutor.info/download/987011")).toBe(
			"rutor:987011",
		);
		expect(extractTopicId("https://rutor.info/torrent/987011/slug")).toBe(
			"rutor:987011",
		);
	});
});

describe("topicUrlVariants", () => {
	test("names a Kinozal topic on every mirror", () => {
		const { urls, prefix } = topicUrlVariants(
			"https://kinozal.guru/details.php?id=1848201",
		);
		expect(urls.toSorted()).toEqual([
			"https://kinozal.guru/details.php?id=1848201",
			"https://kinozal.me/details.php?id=1848201",
			"https://kinozal.tv/details.php?id=1848201",
		]);
		expect(prefix).toBeNull();
	});

	test("matches a Rutor topic with or without the release name", () => {
		expect(topicUrlVariants("https://rutor.info/torrent/987011/slug")).toEqual({
			urls: [
				"https://rutor.info/torrent/987011/slug",
				"https://rutor.info/torrent/987011",
			],
			prefix: "https://rutor.info/torrent/987011/",
		});
	});

	test("leaves RuTracker and unknown links alone", () => {
		const rutracker = "https://rutracker.org/forum/viewtopic.php?t=55";
		expect(topicUrlVariants(rutracker).urls).toEqual([rutracker]);
		expect(topicUrlVariants("https://example.com/x")).toEqual({
			urls: ["https://example.com/x"],
			prefix: null,
		});
	});
});
