import { describe, expect, it } from "vitest";

import {
	type DiscoverData,
	formatReleaseDay,
	isTmdbDown,
	newsText,
	pulseMood,
	pulsePoints,
} from "./home-view";

const live = {
	downloadSpeed: 100,
	uploadSpeed: 40,
	downloading: 0,
	seeding: 0,
};

describe("isTmdbDown", () => {
	const feeds = (first: "error" | "empty") =>
		({
			status: "ok",
			spotlight: [],
			feeds: {
				trendingDay: { status: first },
				trendingWeek: { status: "error" },
			},
		}) as unknown as DiscoverData;

	it("needs every list to fail", () => {
		expect(isTmdbDown(feeds("error"))).toBe(true);
		expect(isTmdbDown(feeds("empty"))).toBe(false);
	});
});

describe("formatReleaseDay", () => {
	it("keeps the calendar day in any time zone", () => {
		expect(formatReleaseDay("2027-01-13", "en-US")).toBe("Jan 13");
		expect(formatReleaseDay("2027-01-13", "ru-RU")).toMatch(/^13 янв/);
	});

	it("has nothing to say about a broken date", () => {
		expect(formatReleaseDay("soon", "ru-RU")).toBeNull();
	});
});

describe("pulseMood", () => {
	it("follows the engine", () => {
		expect(pulseMood(null)).toBe("offline");
		expect(pulseMood(live)).toBe("quiet");
		expect(pulseMood({ ...live, seeding: 2 })).toBe("seeding");
		expect(pulseMood({ ...live, seeding: 2, downloading: 1 })).toBe(
			"downloading",
		);
	});
});

describe("pulsePoints", () => {
	const recentSpeeds = [
		{ t: "2026-12-23T12:00:00.000Z", downloadSpeed: 10, uploadSpeed: 5 },
	];
	const sampledAt = Date.parse("2026-12-23T12:00:00.000Z");

	it("mirrors uploads and appends the current reading", () => {
		expect(
			pulsePoints({ live, today: null, recentSpeeds }, sampledAt + 5000),
		).toEqual([
			{ t: sampledAt, down: 10, up: -5 },
			{ t: sampledAt + 5000, down: 100, up: -40 },
		]);
	});

	it("adds nothing while the engine is down", () => {
		expect(
			pulsePoints({ live: null, today: null, recentSpeeds }, sampledAt + 5000),
		).toHaveLength(1);
	});
});

describe("newsText", () => {
	const t = (key: string, options?: Record<string, unknown>) =>
		options ? `${key}(${Object.values(options).join(",")})` : key;
	const plain = { message: null, previousSize: null, newSize: null };
	const GB = 1024 ** 3;

	it("says how much a release grew, unless it hardly did", () => {
		const updated = { ...plain, kind: "torrent-updated" as const };
		expect(
			newsText({ ...updated, previousSize: 25 * GB, newSize: 26.5 * GB }, t),
		).toBe("updates.events.torrentGrew(1.5 GB)");
		for (const newSize of [25 * GB, 25 * GB + 1024, 20 * GB]) {
			expect(newsText({ ...updated, previousSize: 25 * GB, newSize }, t)).toBe(
				"updates.events.torrentUpdated",
			);
		}
	});

	it("adds the episode count, but not a release name", () => {
		expect(
			newsText({ ...plain, kind: "completed", message: "148 из 148" }, t),
		).toBe("updates.events.completed · 148 из 148");
		expect(
			newsText({ ...plain, kind: "download-started", message: "Film 4K" }, t),
		).toBe("updates.events.downloadStarted");
	});
});
