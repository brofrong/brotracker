import type { TmdbCredentials } from "../settings/provider-settings";
import { fetchTmdbJson } from "../tmdb/fetch-json";
import type { FetchTmdbMetaOutcome, TitleKind } from "./title.types";
import {
	parseMovieDetails,
	parseRecommendations,
	parseTvDetails,
	type TmdbCredits,
	type TmdbMovieDetails,
	type TmdbSimilarResponse,
	type TmdbTvDetails,
} from "./tmdb-meta";

/** Everything the page needs in one TMDB request instead of one per block. */
const APPENDED =
	"credits,recommendations,similar,alternative_titles,translations";

type Appended = {
	credits?: TmdbCredits;
	recommendations?: TmdbSimilarResponse;
	similar?: TmdbSimilarResponse;
};

export function createFetchTmdbMeta(
	resolveCredentials: () => Promise<TmdbCredentials | undefined>,
): (
	kind: TitleKind,
	tmdbId: number,
	language: string,
) => Promise<FetchTmdbMetaOutcome> {
	return async (kind, tmdbId, language) => {
		const credentials = await resolveCredentials();
		if (!credentials) {
			return { status: "unavailable" };
		}

		const segment = kind === "films" ? "movie" : "tv";
		const details = await fetchTmdbJson<
			(TmdbMovieDetails | TmdbTvDetails) & Appended
		>(
			`/${segment}/${tmdbId}?append_to_response=${APPENDED}`,
			credentials,
			language,
		);

		if (!details) {
			return { status: "error" };
		}

		const credits = details.credits ?? {};
		const parsed =
			kind === "films"
				? parseMovieDetails(details as TmdbMovieDetails, credits)
				: parseTvDetails(details as TmdbTvDetails, credits);

		return {
			status: "ok",
			meta: {
				...parsed,
				similar: parseRecommendations(
					details.recommendations,
					details.similar,
					kind,
				),
			},
		};
	};
}
