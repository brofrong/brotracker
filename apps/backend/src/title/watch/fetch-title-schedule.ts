import { fetchWithProxy } from "../../http/fetch-with-proxy";
import type { TmdbCredentials } from "../../settings/provider-settings";
import {
	parseSchedule,
	type TitleSchedule,
	type TmdbScheduleDetails,
} from "./title-schedule";

const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_TITLE_ID = /^tmdb:(films|tv):(\d+)$/u;

export function tmdbTitleOf(
	titleId: string | null,
): { kind: "films" | "tv"; tmdbId: number } | null {
	const match = TMDB_TITLE_ID.exec(titleId ?? "");
	if (!match) return null;
	return {
		kind: match[1] === "films" ? "films" : "tv",
		tmdbId: Number(match[2]),
	};
}

/**
 * Release calendar of a TMDB Title. Throws while TMDB is unreachable or not
 * configured; a Title TMDB doesn't have gets an empty calendar, so it is not
 * asked about again on every run.
 */
export function createFetchTitleSchedule(deps: {
	resolveCredentials: () => Promise<TmdbCredentials | undefined>;
	now: () => string;
}): (titleId: string) => Promise<TitleSchedule> {
	return async (titleId) => {
		const title = tmdbTitleOf(titleId);
		if (!title) throw new Error(`Not a TMDB title: ${titleId}`);
		const credentials = await deps.resolveCredentials();
		if (!credentials) throw new Error("TMDB is not configured");
		const path =
			title.kind === "films"
				? `/movie/${title.tmdbId}?append_to_response=release_dates&`
				: `/tv/${title.tmdbId}?`;
		const response = await fetchWithProxy(
			`${TMDB_BASE}${path}language=ru-RU&api_key=${encodeURIComponent(credentials.apiKey)}`,
			{
				headers: { Accept: "application/json" },
				proxyUrl: credentials.proxyUrl,
			},
		);
		if (response.status === 404) {
			return parseSchedule(title.kind, {}, deps.now());
		}
		if (!response.ok) throw new Error(`TMDB answered ${response.status}`);
		return parseSchedule(
			title.kind,
			(await response.json()) as TmdbScheduleDetails,
			deps.now(),
		);
	};
}
