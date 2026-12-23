import { describe, expect, test } from "bun:test";

import { DEFAULT_WATCHLIST_SETTINGS } from "../settings/watchlist-settings";
import { explainReleases, pickRelease, type PickTarget } from "./release-pick";
import {
	effectiveRules,
	isHdrRelease,
	normalizeWanted,
	titleHasWord,
	type WantedRelease,
	wantedReleaseSchema,
} from "./release-rules";
import type { TitleTorrentCandidate } from "./title.types";

const GB = 1024 ** 3;

const wanted = (overrides: Partial<WantedRelease> = {}): WantedRelease => ({
	minResolution: null,
	maxResolution: null,
	hdr: null,
	voice: null,
	minSizeGb: null,
	maxSizeGb: null,
	includeWords: [],
	excludeWords: [],
	trackers: [],
	...overrides,
});

const target: PickTarget = {
	kind: "films",
	year: 2026,
	names: ["Одиссея", "The Odyssey"],
	season: null,
	seasonYear: null,
};

const release = (
	id: string,
	tail: string,
	overrides: Partial<TitleTorrentCandidate> = {},
): TitleTorrentCandidate => ({
	torrentId: `rutracker:${id}`,
	title: `Одиссея / The Odyssey (Кристофер Нолан) [2026, США, ${tail}]`,
	size: 15 * GB,
	seeds: 50,
	leeches: 1,
	torrentFileUrl: `https://rutracker.org/forum/dl.php?t=${id}`,
	topicUrl: `https://rutracker.org/forum/viewtopic.php?t=${id}`,
	hdr: "SDR",
	resolution: "1080p",
	forumId: "1",
	...overrides,
});

const hd = release("1", "WEB-DL 1080p, Dub");
const uhd = release("2", "UHD BDRemux 2160p, HDR, Dub", {
	resolution: "4K",
	size: 70 * GB,
});
const cube = release("3", "BDRip 1080p, MVO (Кубик в Кубе)");
const kinozal: TitleTorrentCandidate = {
	...release("4", "WEB-DL 1080p, Dub"),
	torrentId: "kinozal:4",
	topicUrl: "https://kinozal.tv/details.php?id=4",
};
const cam = release("5", "CAMRip 1080p, Dub", { seeds: 5000 });
const oldFilm: TitleTorrentCandidate = {
	...uhd,
	torrentId: "rutracker:6",
	title:
		"Космическая одиссея / 2001: A Space Odyssey [1968, США, UHD BDRemux 2160p, HDR, Dub]",
};

function pick(
	candidates: TitleTorrentCandidate[],
	own: WantedRelease | null,
	ignored: string[] = [],
) {
	const result = pickRelease(
		candidates,
		target,
		effectiveRules(DEFAULT_WATCHLIST_SETTINGS, own, ignored),
	);
	return result.status === "found"
		? result.candidate.torrentId
		: result.outcome;
}

describe("waiting for a particular release", () => {
	test("waits for 4K HDR although 1080p is already out", () => {
		const own = wanted({ minResolution: "4K", hdr: "hdr" });
		expect(pick([hd, cube], own)).toBe("below-resolution");
		expect(pick([hd, uhd], own)).toBe("rutracker:2");
		// Without own rules the same search takes 1080p at once.
		expect(pick([hd], null)).toBe("rutracker:1");
	});

	test("only 1080p: a better resolution is not what was asked for", () => {
		const own = wanted({ minResolution: "1080p", maxResolution: "1080p" });
		expect(pick([uhd], own)).toBe("above-resolution");
		expect(pick([uhd, hd], own)).toBe("rutracker:1");
	});

	test("without HDR", () => {
		expect(pick([uhd], wanted({ hdr: "sdr" }))).toBe("not-sdr");
	});

	test("size limits are inclusive", () => {
		expect(pick([hd], wanted({ maxSizeGb: 10 }))).toBe("wrong-size");
		expect(pick([hd], wanted({ minSizeGb: 20 }))).toBe("wrong-size");
		expect(pick([hd], wanted({ minSizeGb: 15, maxSizeGb: 15 }))).toBe(
			"rutracker:1",
		);
	});

	test("every wanted word is required, any stop word rejects", () => {
		expect(pick([hd], wanted({ includeWords: ["кубик в кубе"] }))).toBe(
			"missing-words",
		);
		expect(pick([hd, cube], wanted({ includeWords: ["кубик в кубе"] }))).toBe(
			"rutracker:3",
		);
		expect(
			pick([cube], wanted({ includeWords: ["кубик в кубе", "remux"] })),
		).toBe("missing-words");
		expect(pick([uhd], wanted({ excludeWords: ["remux"] }))).toBe("stop-words");
	});

	test("only the chosen tracker", () => {
		expect(pick([hd], wanted({ trackers: ["kinozal"] }))).toBe("wrong-tracker");
		expect(pick([hd, kinozal], wanted({ trackers: ["kinozal"] }))).toBe(
			"kinozal:4",
		);
	});

	test("own rules loosen the general ones too", () => {
		const original = release("7", "WEB-DL 1080p, Original (Eng)");
		expect(pick([original], null)).toBe("no-voice");
		expect(pick([original], wanted({ voice: "any" }))).toBe("rutracker:7");
	});

	test("a camera rip and another film never pass, whatever the rules", () => {
		const anything = wanted({
			minResolution: "720p",
			hdr: "any",
			voice: "any",
		});
		expect(pick([cam], anything)).toBe("only-camrip");
		expect(pick([oldFilm], anything)).toBe("no-releases");
	});

	test("the release the person already has is not taken again", () => {
		expect(pick([hd], null, [hd.topicUrl])).toBe("already-have");
		expect(pick([hd, kinozal], null, [hd.topicUrl])).toBe("kinozal:4");
		// The same topic under a different mirror address.
		expect(pick([kinozal], null, ["https://kinozal.me/details.php?id=4"])).toBe(
			"already-have",
		);
	});
});

describe("effectiveRules", () => {
	test("no own rules: the general ones as they are", () => {
		expect(
			effectiveRules({ ...DEFAULT_WATCHLIST_SETTINGS, hdrOnly: true }, null),
		).toMatchObject({
			minResolution: "1080p",
			maxResolution: null,
			hdr: "hdr",
			requireRussianVoice: true,
			trackers: [],
		});
	});

	test("an own maximum below the general minimum lowers the minimum", () => {
		expect(
			effectiveRules(
				DEFAULT_WATCHLIST_SETTINGS,
				wanted({ maxResolution: "720p" }),
			),
		).toMatchObject({ minResolution: "720p", maxResolution: "720p" });
	});

	test("own rules that say nothing are dropped", () => {
		expect(normalizeWanted(wanted())).toBeNull();
		expect(normalizeWanted(wanted({ trackers: ["rutor"] }))).not.toBeNull();
	});

	test("impossible ranges are refused", () => {
		expect(
			wantedReleaseSchema.safeParse(wanted({ minSizeGb: 9, maxSizeGb: 3 }))
				.success,
		).toBe(false);
		expect(
			wantedReleaseSchema.safeParse(
				wanted({ minResolution: "4K", maxResolution: "720p" }),
			).success,
		).toBe(false);
	});
});

describe("reading release titles", () => {
	test("HDR written without a number counts; HDRip and HDRezka do not", () => {
		const withTail = (tail: string) => isHdrRelease(release("1", tail));
		expect(withTail("WEB-DL 2160p, HDR, Dub")).toBe(true);
		expect(withTail("WEB-DL 2160p, DV, Dub")).toBe(true);
		expect(withTail("HDRip, Dub")).toBe(false);
		expect(withTail("WEB-DL 1080p, MVO (HDRezka)")).toBe(false);
	});

	test("long words match inside others, short ones stand alone", () => {
		expect(titleHasWord("UHD BDRemux 2160p", "remux")).toBe(true);
		expect(titleHasWord("WEB-DL | LostFilm.TV", "lostfilm")).toBe(true);
		expect(titleHasWord("Dublin [2026, MVO]", "dub")).toBe(false);
		expect(titleHasWord("Звук EAC3", "ac3")).toBe(false);
		expect(titleHasWord("anything", " - ")).toBe(false);
	});
});

describe("explainReleases", () => {
	test("closest first, with every broken rule, other films only counted", () => {
		const rules = effectiveRules(
			DEFAULT_WATCHLIST_SETTINGS,
			wanted({ minResolution: "4K", hdr: "hdr", includeWords: ["remux"] }),
		);
		const findings = explainReleases(
			[
				cam,
				hd,
				{ ...uhd, title: uhd.title.replace("BDRemux", "BDRip") },
				oldFilm,
			],
			target,
			rules,
			"2026-12-23T00:00:00.000Z",
		);
		expect(findings.matched).toBe(3);
		expect(findings.unrelated).toBe(1);
		expect(findings.rejected.map((item) => item.reasons)).toEqual([
			["missing-words"],
			["below-resolution", "no-hdr", "missing-words"],
			["only-camrip", "below-resolution", "no-hdr", "missing-words"],
		]);
	});
});
