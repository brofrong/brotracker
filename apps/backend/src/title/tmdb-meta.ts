import { yearFromDate } from "../tmdb/dates";
import { normalizeTitleName } from "./release-match";
import type {
	TitleCastMember,
	TitleCrewMember,
	TitleKind,
	TitleSeason,
	TitleSimilarItem,
	TmdbMeta,
} from "./title.types";

const POSTER_BASE = "https://image.tmdb.org/t/p/w500";
const BACKDROP_BASE = "https://image.tmdb.org/t/p/w1280";
const PROFILE_BASE = "https://image.tmdb.org/t/p/w185";

const MAX_CAST = 20;

/** Most important first: the order survives the cap on the crew size. */
const KEY_CREW_JOBS = [
	"Director",
	"Creator",
	"Screenplay",
	"Writer",
	"Executive Producer",
];
const MAX_CREW = 8;

type TmdbGenre = { id: number; name: string };

type TmdbCastMember = {
	id?: number;
	name: string;
	character?: string;
	profile_path?: string | null;
};

type TmdbCrewMember = {
	id?: number;
	name: string;
	job: string;
};

type TmdbAltTitle = {
	iso_3166_1?: string;
	title: string;
};

type TmdbTranslation = {
	iso_639_1?: string;
	iso_3166_1?: string;
	data?: {
		title?: string;
		name?: string;
	};
};

type TmdbCollectionRef = { id: number; name: string };

type TmdbMovieDetails = {
	title?: string;
	original_title?: string;
	release_date?: string;
	overview?: string;
	poster_path?: string | null;
	backdrop_path?: string | null;
	genres?: TmdbGenre[];
	runtime?: number | null;
	tagline?: string | null;
	origin_country?: string[];
	production_countries?: Array<{ iso_3166_1?: string }>;
	belongs_to_collection?: TmdbCollectionRef | null;
	vote_average?: number;
	vote_count?: number;
	alternative_titles?: { titles?: TmdbAltTitle[] };
	translations?: { translations?: TmdbTranslation[] };
};

type TmdbTvSeason = {
	season_number?: number;
	air_date?: string | null;
	name?: string;
	poster_path?: string | null;
	episode_count?: number;
};

type TmdbTvDetails = {
	name?: string;
	original_name?: string;
	first_air_date?: string;
	last_air_date?: string | null;
	seasons?: TmdbTvSeason[];
	overview?: string;
	poster_path?: string | null;
	backdrop_path?: string | null;
	genres?: TmdbGenre[];
	status?: string | null;
	number_of_seasons?: number | null;
	number_of_episodes?: number | null;
	tagline?: string | null;
	origin_country?: string[];
	networks?: Array<{ name?: string }>;
	created_by?: Array<{ id?: number; name: string }>;
	vote_average?: number;
	vote_count?: number;
	alternative_titles?: { results?: TmdbAltTitle[] };
	translations?: { translations?: TmdbTranslation[] };
};

type TmdbSimilarEntry = {
	id?: number;
	title?: string;
	name?: string;
	release_date?: string;
	first_air_date?: string;
	poster_path?: string | null;
	vote_average?: number;
};

type TmdbSimilarResponse = {
	results?: TmdbSimilarEntry[];
};

type TmdbCredits = {
	cast?: TmdbCastMember[];
	crew?: TmdbCrewMember[];
};

export function posterUrl(
	posterPath: string | null | undefined,
): string | null {
	if (!posterPath) {
		return null;
	}
	return `${POSTER_BASE}${posterPath}`;
}

export function backdropUrl(
	backdropPath: string | null | undefined,
): string | null {
	if (!backdropPath) {
		return null;
	}
	return `${BACKDROP_BASE}${backdropPath}`;
}

export function profileUrl(
	profilePath: string | null | undefined,
): string | null {
	if (!profilePath) {
		return null;
	}
	return `${PROFILE_BASE}${profilePath}`;
}

export function parseCast(
	cast: TmdbCastMember[] | undefined,
): TitleCastMember[] {
	if (!cast) {
		return [];
	}

	return cast
		.filter((member) => member.id != null)
		.slice(0, MAX_CAST)
		.map((member) => ({
			id: member.id as number,
			name: member.name,
			character: member.character ?? null,
			profileUrl: profileUrl(member.profile_path),
		}));
}

export function parseKeyCrew(
	crew: TmdbCrewMember[] | undefined,
): TitleCrewMember[] {
	if (!crew) {
		return [];
	}

	const seen = new Set<string>();
	const result: TitleCrewMember[] = [];

	const byImportance = KEY_CREW_JOBS.flatMap((job) =>
		crew.filter((member) => member.job === job),
	);
	for (const member of byImportance) {
		const key = `${member.name}:${member.job}`;
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		result.push({
			...(member.id != null ? { id: member.id } : {}),
			name: member.name,
			job: member.job,
		});
		if (result.length >= MAX_CREW) {
			break;
		}
	}

	return result;
}

export function parseSimilar(
	response: TmdbSimilarResponse | null,
	kind: TitleKind,
): TitleSimilarItem[] {
	if (!response?.results) {
		return [];
	}

	const items: TitleSimilarItem[] = [];
	for (const entry of response.results) {
		if (entry.id == null) {
			continue;
		}
		const name = kind === "films" ? entry.title : entry.name;
		if (!name) {
			continue;
		}
		const date = kind === "films" ? entry.release_date : entry.first_air_date;
		items.push({
			titleId: `tmdb:${kind}:${entry.id}`,
			kind,
			name,
			poster: posterUrl(entry.poster_path),
			year: yearFromDate(date),
			rating:
				entry.vote_average != null && entry.vote_average > 0
					? entry.vote_average
					: null,
		});
		if (items.length >= SIMILAR_LIMIT) {
			break;
		}
	}
	return items;
}

const SIMILAR_LIMIT = 20;
/** Below this many recommendations the looser TMDB "similar" list fills the ribbon up. */
const MIN_RECOMMENDATIONS = 6;

/**
 * What to show under «Похожие». TMDB recommendations follow what people watch
 * together; `similar` only matches keywords and genres, so it is the fallback.
 */
export function parseRecommendations(
	recommendations: TmdbSimilarResponse | null | undefined,
	similar: TmdbSimilarResponse | null | undefined,
	kind: TitleKind,
): TitleSimilarItem[] {
	const items = parseSimilar(recommendations ?? null, kind);
	if (items.length >= MIN_RECOMMENDATIONS) {
		return items;
	}
	const seen = new Set(items.map((item) => item.titleId));
	const extra = parseSimilar(similar ?? null, kind).filter(
		(item) => !seen.has(item.titleId),
	);
	return [...items, ...extra].slice(0, SIMILAR_LIMIT);
}

/** Regular seasons in order; the specials (season 0) go last, as nobody starts there. */
export function parseSeasonList(
	seasons: TmdbTvSeason[] | undefined,
): TitleSeason[] {
	return (seasons ?? [])
		.flatMap((season): TitleSeason[] =>
			season.season_number == null
				? []
				: [
						{
							number: season.season_number,
							name: season.name?.trim() ?? "",
							poster: posterUrl(season.poster_path),
							year: yearFromDate(season.air_date ?? undefined),
							episodes:
								season.episode_count != null && season.episode_count > 0
									? season.episode_count
									: null,
						},
					],
		)
		.sort((a, b) => (a.number || Infinity) - (b.number || Infinity));
}

/** TMDB keeps series creators outside the crew list. */
function creatorsAsCrew(
	createdBy: TmdbTvDetails["created_by"],
): TmdbCrewMember[] {
	return (createdBy ?? []).map((person) => ({ ...person, job: "Creator" }));
}

/**
 * Russian alternative names: the RU translation title (if any), then RU
 * alternative titles in TMDB order, trimmed, deduped by normalized form, and
 * excluding blanks and the main and original names.
 */
export function russianAlternativeNames(input: {
	mainName: string;
	originalName: string | null;
	translationName: string | null;
	altTitles: TmdbAltTitle[];
}): string[] {
	const excluded = new Set(
		[input.mainName, input.originalName]
			.filter((name): name is string => name != null)
			.map(normalizeTitleName),
	);

	const candidates: string[] = [];
	if (input.translationName) {
		candidates.push(input.translationName);
	}
	for (const alt of input.altTitles) {
		if (alt.iso_3166_1 === "RU") {
			candidates.push(alt.title);
		}
	}

	const seen = new Set<string>();
	const result: string[] = [];
	for (const candidate of candidates) {
		const name = candidate.trim();
		const normalized = normalizeTitleName(name);
		if (name === "" || excluded.has(normalized) || seen.has(normalized)) {
			continue;
		}
		seen.add(normalized);
		result.push(name);
	}

	return result;
}

/** Season number → TMDB air year; seasons without a usable air date are left out. */
export function parseSeasonAirYears(
	seasons: TmdbTvSeason[] | undefined,
): Record<number, number> {
	const years: Record<number, number> = {};
	for (const season of seasons ?? []) {
		if (season.season_number == null) continue;
		const year = yearFromDate(season.air_date ?? undefined);
		if (year !== null) years[season.season_number] = year;
	}
	return years;
}

export function parseMovieDetails(
	details: TmdbMovieDetails,
	credits: TmdbCredits,
): Omit<TmdbMeta, "similar"> {
	const name = details.title ?? "";
	const originalName = details.original_title ?? null;
	const translationName =
		details.translations?.translations?.find((t) => t.iso_639_1 === "ru")?.data
			?.title ?? null;
	const altTitles = details.alternative_titles?.titles ?? [];

	return {
		kind: "films",
		poster: posterUrl(details.poster_path),
		backdrop: backdropUrl(details.backdrop_path),
		name,
		year: yearFromDate(details.release_date),
		overview: details.overview ?? null,
		genres: (details.genres ?? []).map((g) => g.name),
		cast: parseCast(credits.cast),
		crew: parseKeyCrew(credits.crew),
		runtimeMinutes:
			details.runtime != null && details.runtime > 0 ? details.runtime : null,
		status: null,
		seasons: null,
		seasonAirYears: {},
		lastAirYear: null,
		facts: {
			tagline: details.tagline?.trim() || null,
			countries:
				details.origin_country && details.origin_country.length > 0
					? details.origin_country
					: (details.production_countries ?? []).flatMap((country) =>
							country.iso_3166_1 ? [country.iso_3166_1] : [],
						),
			networks: [],
			releaseDate: details.release_date || null,
			episodes: null,
		},
		originalName,
		alternativeNames: russianAlternativeNames({
			mainName: name,
			originalName,
			translationName,
			altTitles,
		}),
		voteAverage:
			details.vote_average != null && details.vote_average > 0
				? details.vote_average
				: null,
		voteCount:
			details.vote_count != null && details.vote_count > 0
				? details.vote_count
				: null,
	};
}

export function parseTvDetails(
	details: TmdbTvDetails,
	credits: TmdbCredits,
): Omit<TmdbMeta, "similar"> {
	const name = details.name ?? "";
	const originalName = details.original_name ?? null;
	const translationName =
		details.translations?.translations?.find((t) => t.iso_639_1 === "ru")?.data
			?.name ?? null;
	const altTitles = details.alternative_titles?.results ?? [];

	return {
		kind: "tv",
		poster: posterUrl(details.poster_path),
		backdrop: backdropUrl(details.backdrop_path),
		name,
		year: yearFromDate(details.first_air_date),
		overview: details.overview ?? null,
		genres: (details.genres ?? []).map((g) => g.name),
		cast: parseCast(credits.cast),
		crew: parseKeyCrew([
			...creatorsAsCrew(details.created_by),
			...(credits.crew ?? []),
		]),
		runtimeMinutes: null,
		status: details.status ?? null,
		seasons:
			details.number_of_seasons != null && details.number_of_seasons > 0
				? details.number_of_seasons
				: null,
		seasonAirYears: parseSeasonAirYears(details.seasons),
		lastAirYear: yearFromDate(details.last_air_date ?? undefined),
		facts: {
			tagline: details.tagline?.trim() || null,
			countries: details.origin_country ?? [],
			networks: (details.networks ?? []).flatMap((network) =>
				network.name ? [network.name] : [],
			),
			releaseDate: details.first_air_date || null,
			episodes:
				details.number_of_episodes != null && details.number_of_episodes > 0
					? details.number_of_episodes
					: null,
		},
		seasonList: parseSeasonList(details.seasons),
		originalName,
		alternativeNames: russianAlternativeNames({
			mainName: name,
			originalName,
			translationName,
			altTitles,
		}),
		voteAverage:
			details.vote_average != null && details.vote_average > 0
				? details.vote_average
				: null,
		voteCount:
			details.vote_count != null && details.vote_count > 0
				? details.vote_count
				: null,
	};
}

export type {
	TmdbCollectionRef,
	TmdbCredits,
	TmdbMovieDetails,
	TmdbSimilarResponse,
	TmdbTvDetails,
};
