import type { TmdbCredentials } from "../settings/provider-settings";
import { fetchTmdbJson } from "../tmdb/fetch-json";
import type { FetchPersonOutcome } from "./person.types";
import {
	parsePersonCredits,
	parsePersonDetails,
	type TmdbCombinedCredits,
	type TmdbPersonDetails,
} from "./tmdb-person";

export function createFetchTmdbPerson(
	resolveCredentials: () => Promise<TmdbCredentials | undefined>,
): (tmdbId: number, language: string) => Promise<FetchPersonOutcome> {
	return async (tmdbId, language) => {
		const credentials = await resolveCredentials();
		if (!credentials) {
			return { status: "unavailable" };
		}

		const [details, credits] = await Promise.all([
			fetchTmdbJson<TmdbPersonDetails>(
				`/person/${tmdbId}`,
				credentials,
				language,
			),
			fetchTmdbJson<TmdbCombinedCredits>(
				`/person/${tmdbId}/combined_credits`,
				credentials,
				language,
			),
		]);

		if (!details) {
			return { status: "error" };
		}

		return {
			status: "ok",
			person: {
				...parsePersonDetails(details),
				credits: parsePersonCredits(credits),
			},
		};
	};
}
