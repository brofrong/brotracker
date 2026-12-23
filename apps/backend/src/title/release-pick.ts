import {
	type ParsedReleaseTitle,
	parseReleaseTitle,
} from "@brotracker/rutracker-ts/tracker/release-title";

import type { WaitingFindings } from "../db/title/title-watch.schema";
import type { WatchlistSettings } from "../settings/watchlist-settings";
import { scoreTorrentQuality } from "../torrent/quality-score";
import { type MatchTarget, releaseNamesMatch } from "./release-match";
import {
	brokenRules,
	effectiveRules,
	isHdrRelease,
	type RejectReason,
	type Release,
	RELEASE_CHECKS,
	type ReleaseRules,
	resolutionRank,
} from "./release-rules";
import type { TitleTorrentCandidate } from "./title.types";
import type { WaitingOutcome } from "./watch/check-topic-now";

export type PickTarget = MatchTarget & {
	season: number | null;
	/**
	 * tv: TMDB air year of the watched season (the year its releases carry);
	 * `null` when unknown. Ignored for films, which use `year`.
	 */
	seasonYear: number | null;
};

export type PickResult =
	| { status: "found"; candidate: TitleTorrentCandidate }
	| {
			status: "none";
			outcome: Exclude<WaitingOutcome, "search-failed">;
			detail: string | null;
	  };

/** Turned-down releases kept to explain a wait. */
const MAX_REJECTED = 5;

/** Best resolution among a set of candidates; `null` when none report one. */
function bestResolution(
	releases: Release[],
): TitleTorrentCandidate["resolution"] {
	let best: TitleTorrentCandidate["resolution"] = null;
	for (const { candidate } of releases) {
		if (resolutionRank(candidate.resolution) > resolutionRank(best)) {
			best = candidate.resolution;
		}
	}
	return best;
}

function bestByQuality(
	candidates: TitleTorrentCandidate[],
): TitleTorrentCandidate {
	return candidates.reduce((best, candidate) => {
		const candidateScore = scoreTorrentQuality(candidate);
		const bestScore = scoreTorrentQuality(best);
		return candidateScore > bestScore ? candidate : best;
	});
}

/**
 * Strict year rule for auto-download (stricter than the title page's
 * `releaseMatchesTitle`): the release year must be within one year of the
 * film's year / the watched season's air year, and an unknown year on either
 * side never matches — downloading the wrong film is worse than waiting.
 */
function yearFits(parsed: ParsedReleaseTitle, target: PickTarget): boolean {
	const anchor = target.kind === "films" ? target.year : target.seasonYear;
	if (parsed.year === null || anchor === null) return false;
	return Math.abs(parsed.year - anchor) <= 1;
}

function matchesTarget(
	parsed: ParsedReleaseTitle,
	target: PickTarget,
): boolean {
	if (!releaseNamesMatch(parsed, target.names)) return false;
	if (!yearFits(parsed, target)) return false;
	if (target.kind === "tv") {
		return target.season !== null && parsed.season === target.season;
	}
	return true;
}

function matchingReleases(
	candidates: TitleTorrentCandidate[],
	target: PickTarget,
): Release[] {
	return candidates
		.map((candidate) => ({
			candidate,
			parsed: parseReleaseTitle(candidate.title),
		}))
		.filter(({ parsed }) => matchesTarget(parsed, target));
}

function toRules(rules: WatchlistSettings | ReleaseRules): ReleaseRules {
	return "ignoredTopics" in rules ? rules : effectiveRules(rules, null);
}

/**
 * Picks the best release for a «Жду» watch: the title/year/season match first,
 * then rule by rule (`RELEASE_CHECKS`). The outcome reported is the rule that
 * emptied the surviving set — the furthest one, not the first candidate's
 * failure.
 */
export function pickRelease(
	candidates: TitleTorrentCandidate[],
	target: PickTarget,
	settings: WatchlistSettings | ReleaseRules,
): PickResult {
	const rules = toRules(settings);
	let left = matchingReleases(candidates, target);
	if (left.length === 0) {
		return { status: "none", outcome: "no-releases", detail: null };
	}

	for (const { reason, isBroken } of RELEASE_CHECKS) {
		const passing = left.filter((release) => !isBroken(release, rules));
		if (passing.length === 0) {
			return {
				status: "none",
				outcome: reason,
				detail: reason === "below-resolution" ? bestResolution(left) : null,
			};
		}
		left = passing;
	}

	return {
		status: "found",
		candidate: bestByQuality(left.map(({ candidate }) => candidate)),
	};
}

/** What a search saw and why nothing in it was good enough. */
export function explainReleases(
	candidates: TitleTorrentCandidate[],
	target: PickTarget,
	rules: ReleaseRules,
	checkedAt: string,
): WaitingFindings {
	const matching = matchingReleases(candidates, target);
	const rejected = matching
		.map((release) => ({ release, reasons: brokenRules(release, rules) }))
		.filter(({ reasons }) => reasons.length > 0)
		.sort(
			(a, b) =>
				a.reasons.length - b.reasons.length ||
				scoreTorrentQuality(b.release.candidate) -
					scoreTorrentQuality(a.release.candidate),
		)
		.slice(0, MAX_REJECTED)
		.map(({ release: { candidate }, reasons }) => ({
			title: candidate.title,
			topicUrl: candidate.topicUrl,
			torrentId: candidate.torrentId,
			size: candidate.size,
			seeds: candidate.seeds,
			resolution: candidate.resolution,
			isHdr: isHdrRelease(candidate),
			reasons,
		}));
	return {
		checkedAt,
		matched: matching.length,
		unrelated: candidates.length - matching.length,
		rejected,
	};
}

/**
 * The best release there is, for a person who wants the Title now: the rules
 * only order the choice, and `reasons` say which of them it breaks. Releases
 * nobody seeds and camrips come last, whatever else they have.
 */
export function pickBestAvailable(
	candidates: TitleTorrentCandidate[],
	target: PickTarget,
	rules: ReleaseRules,
): { candidate: TitleTorrentCandidate; reasons: RejectReason[] } | null {
	const [best] = matchingReleases(candidates, target)
		.map((release) => ({
			candidate: release.candidate,
			reasons: brokenRules(release, rules),
			score: scoreTorrentQuality(release.candidate),
		}))
		.sort(
			(a, b) =>
				Number(a.candidate.seeds === 0) - Number(b.candidate.seeds === 0) ||
				Number(a.reasons.includes("only-camrip")) -
					Number(b.reasons.includes("only-camrip")) ||
				a.reasons.length - b.reasons.length ||
				b.score - a.score,
		);
	return best ? { candidate: best.candidate, reasons: best.reasons } : null;
}
