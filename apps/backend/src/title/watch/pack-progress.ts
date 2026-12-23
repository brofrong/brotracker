import { parseReleaseTitle } from "@brotracker/rutracker-ts/tracker/release-title";

import type { TitleSchedule } from "../../db/title/title-watch.schema";
import { type EpisodeProgress, parseEpisodeProgress } from "./episode-progress";

export type PackFile = {
	path: string[];
	/** Chosen for download. */
	included: boolean;
	done: boolean;
	playable: boolean;
	isSample: boolean;
};

export type PackFacts = {
	/** Tracker title of the topic, when known: carries "N из M" and the season. */
	releaseTitle: string | null;
	torrentName: string;
	files: PackFile[];
};

export type PackProgress = {
	/** Season(s) the pack covers; null when it can't be told. */
	season: number | null;
	episodes: EpisodeProgress | null;
	/** Every episode of the pack's season(s) is in it and on disk. */
	isWhole: boolean;
};

/** S01E02, S01E02E03, S01E02-03 */
const SEASON_EPISODE =
	/(?<![\p{L}\p{N}])S(\d{1,2})[ ._-]*E(\d{1,3})(?:-?E(\d{1,3})(?!\d)|-(\d{1,3})(?![\dp]))?/iu;
/** 1x02; the digits before "x" keep 1920x1080 out. */
const CROSS = /(?<!\d)(\d{1,2})x(\d{2,3})(?!\d)/iu;
const EPISODE_WORD =
	/(?<![\p{L}\p{N}])(?:E|Ep|Episode|Серия)[ ._-]*(\d{1,3})(?!\d)/iu;
const NUMBER_FIRST = /^(\d{1,3})(?=[ ._)-]|$)/u;
const NUMBER_SERIES = /(?<!\d)(\d{1,3})[ ._-]*(?:серия|я серия)/iu;
const DIRECTORY_SEASON =
	/(?<![\p{L}\p{N}])(?:Season|Сезон|S)[ ._:-]*(\d{1,2})(?!\d)|(?<!\d)(\d{1,2})(?:-?[йы]и?)?[ ._-]*сезон/iu;
/** A longer run in one file is a misread, not a multi-episode file. */
const MAX_EPISODES_IN_FILE = 6;

type EpisodeKey = { season: number | null; episodes: number[] };

function range(from: number, to: number | null): number[] {
	if (to === null || to <= from || to - from >= MAX_EPISODES_IN_FILE) {
		return [from];
	}
	return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

/** Which episode(s) a video file is; null when its name doesn't say. */
export function parseEpisodeFile(path: string[]): EpisodeKey | null {
	const file = (path.at(-1) ?? "").replace(/\.[a-z0-9]{2,4}$/iu, "");
	const full = SEASON_EPISODE.exec(file);
	if (full) {
		const last = full[3] ?? full[4];
		return {
			season: Number(full[1]),
			episodes: range(Number(full[2]), last ? Number(last) : null),
		};
	}
	const cross = CROSS.exec(file);
	if (cross) {
		return { season: Number(cross[1]), episodes: [Number(cross[2])] };
	}
	const single =
		EPISODE_WORD.exec(file) ??
		NUMBER_SERIES.exec(file) ??
		NUMBER_FIRST.exec(file);
	if (!single) return null;
	let season: number | null = null;
	for (const directory of path.slice(0, -1).reverse()) {
		const match = DIRECTORY_SEASON.exec(directory);
		if (match) {
			season = Number(match[1] ?? match[2]);
			break;
		}
	}
	return { season, episodes: [Number(single[1])] };
}

/**
 * How much of its season(s) a series torrent holds. A pack is whole when its
 * episode files cover TMDB's count or the tracker's own "10 из 10". Anything
 * unclear is "not whole": the watch goes on.
 */
export function packProgress(input: {
	facts: PackFacts;
	season: number | null;
	schedule: TitleSchedule | null;
	/** The torrent finished everything chosen for download. */
	isDownloaded: boolean;
}): PackProgress {
	const { facts, schedule } = input;
	const names = [facts.releaseTitle, facts.torrentName].filter(
		(name) => name !== null,
	);
	const marker =
		names.map(parseEpisodeProgress).find((found) => found !== null) ?? null;
	const onlySeason =
		schedule?.seasons.length === 1
			? (schedule.seasons[0]?.number ?? null)
			: null;
	const named =
		names.map((name) => parseReleaseTitle(name).season).find(Boolean) ?? null;
	const fallbackSeason = named ?? input.season ?? onlySeason;

	const videos = facts.files.filter((file) => file.playable && !file.isSample);
	const bySeason = new Map<number, Set<number>>();
	const withoutSeason = new Set<number>();
	for (const file of videos) {
		if (!file.included || !file.done) continue;
		const key = parseEpisodeFile([facts.torrentName, ...file.path]);
		if (!key || key.season === 0) continue;
		const season = key.season ?? fallbackSeason;
		if (season === null) {
			for (const episode of key.episodes) withoutSeason.add(episode);
			continue;
		}
		const episodes = bySeason.get(season) ?? new Set<number>();
		for (const episode of key.episodes) episodes.add(episode);
		bySeason.set(season, episodes);
	}

	const seasons = [...bySeason].map(([number, found]) => ({
		number,
		have: found.size,
		total:
			schedule?.seasons.find((season) => season.number === number)?.episodes ??
			0,
	}));
	const isKnown =
		seasons.length > 0 &&
		withoutSeason.size === 0 &&
		seasons.every(({ total }) => total > 0);

	let episodes: EpisodeProgress | null = marker;
	if (isKnown) {
		const total = seasons.reduce((sum, season) => sum + season.total, 0);
		const have = seasons.reduce(
			(sum, season) => sum + Math.min(season.have, season.total),
			0,
		);
		episodes = { have, total };
	} else if (marker && seasons.length === 1 && seasons[0]) {
		episodes = {
			have: Math.min(seasons[0].have, marker.total),
			total: marker.total,
		};
	}

	const isEverythingOnDisk =
		input.isDownloaded &&
		videos.length > 0 &&
		videos.every((file) => file.included && file.done);
	// The cached tracker title can be newer than the torrent on disk, so the
	// marker counts only when that many episodes are really there.
	const onDisk = seasons[0]?.have ?? (withoutSeason.size || videos.length);
	const isMarkedWhole =
		marker !== null &&
		marker.have === marker.total &&
		seasons.length <= 1 &&
		onDisk >= marker.total;
	const isCounted =
		isKnown && seasons.every(({ have, total }) => have >= total);

	return {
		season:
			seasons.length === 1 && seasons[0] ? seasons[0].number : fallbackSeason,
		episodes,
		isWhole: isEverythingOnDisk && (isMarkedWhole || isCounted),
	};
}
