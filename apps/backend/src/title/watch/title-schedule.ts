import type { TitleSchedule } from "../../db/title/title-watch.schema";
import type { TitleKind } from "../title.types";

export type { TitleSchedule } from "../../db/title/title-watch.schema";

type TmdbEpisode = {
	air_date?: string | null;
	episode_number?: number;
	season_number?: number;
	name?: string | null;
};

/** The part of TMDB `/movie/{id}` (with `release_dates`) and `/tv/{id}` used here. */
export type TmdbScheduleDetails = {
	status?: string | null;
	release_date?: string | null;
	release_dates?: {
		results?: Array<{
			release_dates?: Array<{ type?: number; release_date?: string }>;
		}>;
	};
	next_episode_to_air?: TmdbEpisode | null;
	last_episode_to_air?: TmdbEpisode | null;
	seasons?: Array<{
		season_number?: number;
		episode_count?: number;
		air_date?: string | null;
	}>;
};

/** TMDB release types: 4 = digital, 5 = physical. Good releases appear after these. */
const HOME_RELEASE_TYPES = new Set([4, 5]);
/** The series will get no more episodes. */
const OVER_STATUSES = new Set(["Ended", "Canceled"]);

const HOUR_MS = 60 * 60 * 1000;
const REFRESH_AFTER_MS = 20 * HOUR_MS;
/** Older data is not a reason to stop watching: the series may have been renewed. */
const TRUST_FOR_MS = 7 * 24 * HOUR_MS;

function dateOnly(value: string | null | undefined): string | null {
	const date = value?.slice(0, 10);
	return date && /^\d{4}-\d{2}-\d{2}$/u.test(date) ? date : null;
}

function parseEpisode(episode: TmdbEpisode | null | undefined) {
	const airDate = dateOnly(episode?.air_date);
	if (
		!episode ||
		!airDate ||
		episode.season_number == null ||
		episode.episode_number == null
	) {
		return null;
	}
	return {
		season: episode.season_number,
		episode: episode.episode_number,
		airDate,
		name: episode.name?.trim() || null,
	};
}

function earliestHomeRelease(details: TmdbScheduleDetails): string | null {
	const dates = (details.release_dates?.results ?? [])
		.flatMap((country) => country.release_dates ?? [])
		.filter(({ type }) => type !== undefined && HOME_RELEASE_TYPES.has(type))
		.map(({ release_date }) => dateOnly(release_date))
		.filter((date) => date !== null)
		.sort();
	return dates[0] ?? null;
}

export function parseSchedule(
	kind: TitleKind,
	details: TmdbScheduleDetails,
	fetchedAt: string,
): TitleSchedule {
	const status = details.status?.trim() || null;
	if (kind === "films") {
		return {
			fetchedAt,
			status,
			releaseDate: dateOnly(details.release_date),
			digitalDate: earliestHomeRelease(details),
			nextEpisode: null,
			lastEpisode: null,
			seasons: [],
		};
	}
	const last = parseEpisode(details.last_episode_to_air);
	return {
		fetchedAt,
		status,
		releaseDate: null,
		digitalDate: null,
		nextEpisode: parseEpisode(details.next_episode_to_air),
		lastEpisode: last
			? { season: last.season, episode: last.episode, airDate: last.airDate }
			: null,
		seasons: (details.seasons ?? []).flatMap((season) =>
			season.season_number != null && season.season_number > 0
				? [
						{
							number: season.season_number,
							episodes: season.episode_count ?? 0,
							airDate: dateOnly(season.air_date),
						},
					]
				: [],
		),
	};
}

function ageOf(schedule: TitleSchedule, now: string): number {
	return new Date(now).getTime() - new Date(schedule.fetchedAt).getTime();
}

export function isScheduleStale(
	schedule: TitleSchedule | null,
	now: string,
): boolean {
	return schedule === null || ageOf(schedule, now) >= REFRESH_AFTER_MS;
}

/**
 * Whether TMDB says the series is over. `null` = not known (no data, or too
 * old to trust), which never completes anything. A series between seasons
 * ("Returning Series") or with an announced episode goes on.
 */
export function isSeriesOver(
	schedule: TitleSchedule | null,
	now: string,
): boolean | null {
	if (
		schedule === null ||
		schedule.status === null ||
		ageOf(schedule, now) >= TRUST_FOR_MS
	) {
		return null;
	}
	return OVER_STATUSES.has(schedule.status) && schedule.nextEpisode === null;
}

/** The next season TMDB already lists after `season`; null when there is none. */
export function seasonAfter(
	schedule: TitleSchedule | null,
	season: number | null,
): number | null {
	if (!schedule || season === null) return null;
	const later = [
		...schedule.seasons.map(({ number }) => number),
		...(schedule.nextEpisode ? [schedule.nextEpisode.season] : []),
	].filter((number) => number > season);
	return later.length > 0 ? Math.min(...later) : null;
}
