import type { ParsedReleaseTitle } from "@brotracker/rutracker-ts/tracker/release-title";
import {
	parseTorrentId,
	TRACKER_SOURCES,
	type TrackerSource,
} from "@brotracker/rutracker-ts/tracker/torrent-id";
import { z } from "zod";

import type {
	RejectedRelease,
	TitleWatchResolution,
	WantedRelease,
} from "../db/title/title-watch.schema";
import type { WatchlistSettings } from "../settings/watchlist-settings";
import { normalizeTitleName } from "./release-match";
import type { TitleTorrentCandidate } from "./title.types";
import { extractTopicId } from "./topic-tag";

export type { WantedRelease } from "../db/title/title-watch.schema";

/** Trackers count in binary gigabytes, like `formatBytes` on the page. */
const GIGABYTE = 1024 ** 3;

const resolutionSchema = z.enum(["720p", "1080p", "4K"]).nullable();
const sizeSchema = z.number().positive().max(10_000).nullable();
const wordsSchema = z.array(z.string().trim().min(1).max(80)).max(20);

const RESOLUTION_RANK: Record<
	NonNullable<TitleTorrentCandidate["resolution"]>,
	number
> = { "4K": 3, "1080p": 2, "720p": 1, SD: 0 };

/** A missing resolution ranks below every known one, including SD. */
export function resolutionRank(
	resolution: TitleTorrentCandidate["resolution"],
): number {
	return resolution === null ? -1 : RESOLUTION_RANK[resolution];
}

export const wantedReleaseSchema = z
	.object({
		minResolution: resolutionSchema,
		maxResolution: resolutionSchema,
		hdr: z.enum(["any", "hdr", "sdr"]).nullable(),
		voice: z.enum(["any", "russian"]).nullable(),
		minSizeGb: sizeSchema,
		maxSizeGb: sizeSchema,
		includeWords: wordsSchema,
		excludeWords: wordsSchema,
		trackers: z.array(z.enum(TRACKER_SOURCES)).max(TRACKER_SOURCES.length),
	})
	.refine(
		(wanted) =>
			wanted.minSizeGb === null ||
			wanted.maxSizeGb === null ||
			wanted.minSizeGb <= wanted.maxSizeGb,
		{ message: "Минимальный размер больше максимального" },
	)
	.refine(
		(wanted) =>
			wanted.minResolution === null ||
			wanted.maxResolution === null ||
			resolutionRank(wanted.minResolution) <=
				resolutionRank(wanted.maxResolution),
		{ message: "Минимальное разрешение выше максимального" },
	) satisfies z.ZodType<WantedRelease>;

/** Rules that change nothing are no rules: the general ones stay in charge. */
export function normalizeWanted(
	wanted: WantedRelease | null,
): WantedRelease | null {
	if (!wanted) return null;
	const isEmpty =
		wanted.minResolution === null &&
		wanted.maxResolution === null &&
		wanted.hdr === null &&
		wanted.voice === null &&
		wanted.minSizeGb === null &&
		wanted.maxSizeGb === null &&
		wanted.includeWords.length === 0 &&
		wanted.excludeWords.length === 0 &&
		wanted.trackers.length === 0;
	return isEmpty ? null : wanted;
}

/** The rules one watch is actually searched by. */
export type ReleaseRules = {
	minResolution: TitleWatchResolution;
	maxResolution: TitleWatchResolution | null;
	hdr: "any" | "hdr" | "sdr";
	requireRussianVoice: boolean;
	/** bytes */
	minSize: number | null;
	/** bytes */
	maxSize: number | null;
	includeWords: string[];
	excludeWords: string[];
	/** Empty = any. */
	trackers: TrackerSource[];
	ignoredTopics: string[];
};

/** The general rules from Settings with the person's own rules on top. */
export function effectiveRules(
	settings: WatchlistSettings,
	wanted: WantedRelease | null,
	ignoredTopics: string[] = [],
): ReleaseRules {
	const maxResolution = wanted?.maxResolution ?? null;
	let minResolution = wanted?.minResolution ?? settings.minResolution;
	// "At most 720p" under a general "at least 1080p" could never be met.
	if (
		maxResolution !== null &&
		resolutionRank(minResolution) > resolutionRank(maxResolution)
	) {
		minResolution = maxResolution;
	}
	return {
		minResolution,
		maxResolution,
		hdr: wanted?.hdr ?? (settings.hdrOnly ? "hdr" : "any"),
		requireRussianVoice: wanted?.voice
			? wanted.voice === "russian"
			: settings.requireRussianVoice,
		minSize: wanted?.minSizeGb != null ? wanted.minSizeGb * GIGABYTE : null,
		maxSize: wanted?.maxSizeGb != null ? wanted.maxSizeGb * GIGABYTE : null,
		includeWords: wanted?.includeWords ?? [],
		excludeWords: wanted?.excludeWords ?? [],
		trackers: wanted?.trackers ?? [],
		ignoredTopics,
	};
}

export type Release = {
	candidate: TitleTorrentCandidate;
	parsed: ParsedReleaseTitle;
};

const HDR_TOKEN =
	/(?<![\p{L}\p{N}])(?:HDR|HDR10\+?|HDR10Plus|HLG|DV|DoVi|Dolby ?Vision)(?![\p{L}\p{N}])/iu;

/** The tracker flag knows only "HDR10" and "Dolby Vision"; titles often say plain "HDR" or "DV". */
export function isHdrRelease(candidate: TitleTorrentCandidate): boolean {
	return candidate.hdr === "HDR" || HDR_TOKEN.test(candidate.title);
}

/** Below this length a word must stand alone: "AC3" is not "EAC3", "Dub" is not "Dublin". */
const SUBSTRING_MIN_LENGTH = 4;

/**
 * Whether the release title has this word or phrase, whatever the case and
 * punctuation. Longer words also match inside others ("Remux" in "BDRemux").
 */
export function titleHasWord(title: string, word: string): boolean {
	const needle = normalizeTitleName(word);
	if (needle === "") return false;
	const haystack = normalizeTitleName(title);
	return needle.length >= SUBSTRING_MIN_LENGTH
		? haystack.includes(needle)
		: ` ${haystack} `.includes(` ${needle} `);
}

function trackerOf(candidate: TitleTorrentCandidate): TrackerSource | null {
	try {
		return parseTorrentId(candidate.torrentId).source;
	} catch {
		return null;
	}
}

function isIgnored(candidate: TitleTorrentCandidate, rules: ReleaseRules) {
	if (rules.ignoredTopics.length === 0) return false;
	const topicId = extractTopicId(candidate.topicUrl);
	return rules.ignoredTopics.some(
		(topicUrl) =>
			topicUrl === candidate.topicUrl ||
			(topicId !== null && extractTopicId(topicUrl) === topicId),
	);
}

export type RejectReason = RejectedRelease["reasons"][number];

/** Every rule a release can break, in the order they are explained to the person. */
export const RELEASE_CHECKS: ReadonlyArray<{
	reason: RejectReason;
	isBroken: (release: Release, rules: ReleaseRules) => boolean;
}> = [
	{
		reason: "wrong-tracker",
		isBroken: ({ candidate }, rules) => {
			if (rules.trackers.length === 0) return false;
			const source = trackerOf(candidate);
			return source === null || !rules.trackers.includes(source);
		},
	},
	{
		reason: "already-have",
		isBroken: ({ candidate }, rules) => isIgnored(candidate, rules),
	},
	{ reason: "only-camrip", isBroken: ({ parsed }) => parsed.isCamrip },
	{
		reason: "below-resolution",
		isBroken: ({ candidate }, rules) =>
			resolutionRank(candidate.resolution) <
			resolutionRank(rules.minResolution),
	},
	{
		reason: "above-resolution",
		isBroken: ({ candidate }, rules) =>
			rules.maxResolution !== null &&
			resolutionRank(candidate.resolution) >
				resolutionRank(rules.maxResolution),
	},
	{
		reason: "no-hdr",
		isBroken: ({ candidate }, rules) =>
			rules.hdr === "hdr" && !isHdrRelease(candidate),
	},
	{
		reason: "not-sdr",
		isBroken: ({ candidate }, rules) =>
			rules.hdr === "sdr" && isHdrRelease(candidate),
	},
	{
		reason: "no-voice",
		isBroken: ({ parsed }, rules) =>
			rules.requireRussianVoice && !parsed.hasRussianVoice,
	},
	{
		reason: "wrong-size",
		isBroken: ({ candidate }, rules) =>
			(rules.minSize !== null && candidate.size < rules.minSize) ||
			(rules.maxSize !== null && candidate.size > rules.maxSize),
	},
	{
		reason: "missing-words",
		isBroken: ({ candidate }, rules) =>
			!rules.includeWords.every((word) => titleHasWord(candidate.title, word)),
	},
	{
		reason: "stop-words",
		isBroken: ({ candidate }, rules) =>
			rules.excludeWords.some((word) => titleHasWord(candidate.title, word)),
	},
];

/** Every rule this release breaks; empty when it is the one to download. */
export function brokenRules(
	release: Release,
	rules: ReleaseRules,
): RejectReason[] {
	return RELEASE_CHECKS.filter(({ isBroken }) => isBroken(release, rules)).map(
		({ reason }) => reason,
	);
}
