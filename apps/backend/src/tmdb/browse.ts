import { fetchWithProxy } from "../http/fetch-with-proxy";
import type { TmdbCredentials } from "../settings/provider-settings";
import { logger } from "../utils/logger";
import { yearFromDate } from "./dates";

const TMDB_BASE = "https://api.themoviedb.org/3";
/** Slightly smaller poster for dense grids / carousels. */
const BROWSE_POSTER_BASE = "https://image.tmdb.org/t/p/w342";
/** Thumbnail poster for suggestion rows. */
const SUGGEST_POSTER_BASE = "https://image.tmdb.org/t/p/w92";
/** TMDB refuses `page` above 500 whatever `total_pages` says. */
const MAX_TMDB_PAGE = 500;

export type BrowseCard = {
	titleId: string;
	name: string;
	poster: string | null;
	year: number | null;
	kind: "films" | "tv";
	/** TMDB vote average rounded to 1 decimal; `null` when unrated. */
	rating: number | null;
};

export type TitleSuggestion = BrowseCard & {
	/** `null` when it repeats `name`. */
	originalName: string | null;
};

type BrowseKind = BrowseCard["kind"];

/**
 * Genres the browse page filters by. TMDB numbers film and series genres
 * separately; a genre with one id exists for that kind only.
 */
const TMDB_GENRES = {
	action: { films: 28, tv: 10759 },
	adventure: { films: 12, tv: 10759 },
	animation: { films: 16, tv: 16 },
	comedy: { films: 35, tv: 35 },
	crime: { films: 80, tv: 80 },
	documentary: { films: 99, tv: 99 },
	drama: { films: 18, tv: 18 },
	family: { films: 10751, tv: 10751 },
	fantasy: { films: 14, tv: 10765 },
	history: { films: 36 },
	horror: { films: 27 },
	mystery: { films: 9648, tv: 9648 },
	romance: { films: 10749 },
	scifi: { films: 878, tv: 10765 },
	thriller: { films: 53 },
	war: { films: 10752, tv: 10768 },
	western: { films: 37, tv: 37 },
} as const satisfies Record<string, { films: number; tv?: number }>;

export type BrowseGenre = keyof typeof TMDB_GENRES;

export const BROWSE_GENRES = Object.keys(TMDB_GENRES) as [
	BrowseGenre,
	...BrowseGenre[],
];

export const BROWSE_SORTS = ["popular", "rating", "newest"] as const;
export type BrowseSort = (typeof BROWSE_SORTS)[number];

export type DiscoverFilters = {
	/** Both kinds when absent. */
	kind?: BrowseKind;
	genre?: BrowseGenre;
	/** Inclusive release years. */
	years?: { from: number; to: number };
	sort?: BrowseSort;
};

export type SearchFilters = {
	query: string;
	kind?: BrowseKind;
	year?: number;
};

export type BrowsePage = {
	items: BrowseCard[];
	page: number;
	totalPages: number;
};

export type BrowseOutcome<T = BrowsePage> =
	{ status: "ok"; data: T } | { status: "unavailable" } | { status: "error" };

export type TmdbBrowseItem = {
	id: number;
	media_type?: string;
	title?: string;
	name?: string;
	original_title?: string;
	original_name?: string;
	poster_path?: string | null;
	release_date?: string;
	first_air_date?: string;
	vote_average?: number;
};

type TmdbBrowseResponse = {
	page?: number;
	total_pages?: number;
	results?: TmdbBrowseItem[];
};

export type TmdbBrowseDeps = {
	resolveCredentials: () => Promise<TmdbCredentials | undefined>;
	fetchJson?: (url: string, proxyUrl: string | null) => Promise<Response>;
	now?: () => Date;
};

function browsePoster(posterPath: string | null | undefined): string | null {
	if (!posterPath) {
		return null;
	}
	return `${BROWSE_POSTER_BASE}${posterPath}`;
}

/** TMDB returns 0 for unrated titles — treat that as "no rating". */
function browseRating(voteAverage: number | undefined): number | null {
	if (!voteAverage || voteAverage <= 0) {
		return null;
	}
	return Math.round(voteAverage * 10) / 10;
}

export function mapBrowseItem(item: TmdbBrowseItem): BrowseCard | null {
	if (item.media_type === "movie") {
		return {
			titleId: `tmdb:films:${item.id}`,
			name: item.title?.trim() || "Без названия",
			poster: browsePoster(item.poster_path),
			year: yearFromDate(item.release_date),
			kind: "films",
			rating: browseRating(item.vote_average),
		};
	}

	if (item.media_type === "tv") {
		return {
			titleId: `tmdb:tv:${item.id}`,
			name: item.name?.trim() || "Без названия",
			poster: browsePoster(item.poster_path),
			year: yearFromDate(item.first_air_date),
			kind: "tv",
			rating: browseRating(item.vote_average),
		};
	}

	return null;
}

export function mapSuggestItem(item: TmdbBrowseItem): TitleSuggestion | null {
	const card = mapBrowseItem(item);
	if (!card) {
		return null;
	}
	const original = (item.original_title ?? item.original_name)?.trim() || null;
	return {
		...card,
		poster: item.poster_path
			? `${SUGGEST_POSTER_BASE}${item.poster_path}`
			: null,
		originalName:
			original?.toLowerCase() === card.name.toLowerCase() ? null : original,
	};
}

/** `kind`: the endpoint serves one kind and its rows carry no `media_type`. */
function mapBrowsePage(
	body: TmdbBrowseResponse,
	kind: BrowseKind | null,
): BrowsePage {
	const items = (body.results ?? [])
		.map((item) =>
			mapBrowseItem(
				kind
					? { ...item, media_type: kind === "films" ? "movie" : "tv" }
					: item,
			),
		)
		.filter((card): card is BrowseCard => card != null);

	return {
		items,
		page: body.page ?? 1,
		totalPages: Math.min(MAX_TMDB_PAGE, Math.max(1, body.total_pages ?? 1)),
	};
}

/**
 * Film, series, film, series… TMDB lists the kinds separately and their
 * popularity is not comparable, so each keeps its own order.
 */
function interleave(films: BrowsePage, tv: BrowsePage): BrowsePage {
	const items: BrowseCard[] = [];
	for (let i = 0; i < Math.max(films.items.length, tv.items.length); i++) {
		for (const card of [films.items[i], tv.items[i]]) {
			if (card) {
				items.push(card);
			}
		}
	}
	return {
		items,
		page: films.page,
		totalPages: Math.max(films.totalPages, tv.totalPages),
	};
}

/** Votes a title needs before its average means anything. */
const MIN_VOTES: Record<BrowseSort, number | null> = {
	popular: null,
	rating: 300,
	newest: 10,
};

/** `/discover/{movie,tv}` query, or `null` when the kind has no such genre. */
function discoverPath(
	kind: BrowseKind,
	filters: DiscoverFilters,
	page: number,
	today: string,
): string | null {
	const dateField =
		kind === "films" ? "primary_release_date" : "first_air_date";
	const sort = filters.sort ?? "popular";
	const params = new URLSearchParams({
		page: String(page),
		sort_by: {
			popular: "popularity.desc",
			rating: "vote_average.desc",
			newest: `${dateField}.desc`,
		}[sort],
	});

	if (filters.genre) {
		const ids: { films: number; tv?: number } = TMDB_GENRES[filters.genre];
		const id = ids[kind];
		if (id === undefined) {
			return null;
		}
		params.set("with_genres", String(id));
	}
	const minVotes = MIN_VOTES[sort];
	if (minVotes !== null) {
		params.set("vote_count.gte", String(minVotes));
	}
	if (filters.years) {
		params.set(`${dateField}.gte`, `${filters.years.from}-01-01`);
	}
	const lastDay = filters.years ? `${filters.years.to}-12-31` : null;
	if (sort === "newest" && (!lastDay || lastDay > today)) {
		params.set(`${dateField}.lte`, today);
	} else if (lastDay) {
		params.set(`${dateField}.lte`, lastDay);
	}

	return `/discover/${kind === "films" ? "movie" : "tv"}?${params}`;
}

async function defaultFetchJson(
	url: string,
	proxyUrl: string | null,
): Promise<Response> {
	return fetchWithProxy(url, {
		headers: { Accept: "application/json" },
		proxyUrl,
	});
}

export function createTmdbBrowse(deps: TmdbBrowseDeps) {
	const fetchJson = deps.fetchJson ?? defaultFetchJson;
	const now = deps.now ?? (() => new Date());

	async function request<T>(
		pathAndQuery: string,
		logLabel: string,
		language: string,
		map: (body: TmdbBrowseResponse) => T,
	): Promise<BrowseOutcome<T>> {
		const credentials = await deps.resolveCredentials();
		if (!credentials) {
			return { status: "unavailable" };
		}

		const url = `${TMDB_BASE}${pathAndQuery}${
			pathAndQuery.includes("?") ? "&" : "?"
		}api_key=${encodeURIComponent(credentials.apiKey)}&language=${encodeURIComponent(language)}`;

		try {
			const response = await fetchJson(url, credentials.proxyUrl);
			if (!response.ok) {
				logger.warn(
					{ status: response.status, path: pathAndQuery },
					`${logLabel} failed`,
				);
				return { status: "error" };
			}

			const body = (await response.json()) as TmdbBrowseResponse;
			return { status: "ok", data: map(body) };
		} catch (err) {
			logger.warn(
				{ err: err instanceof Error ? err.message : String(err) },
				`${logLabel} error`,
			);
			return { status: "error" };
		}
	}

	const requestPage = (
		pathAndQuery: string,
		logLabel: string,
		language: string,
		kind: BrowseKind | null = null,
	) =>
		request(pathAndQuery, logLabel, language, (body) =>
			mapBrowsePage(body, kind),
		);

	/**
	 * One kind, or both interleaved. `pathFor` returns `null` for a kind that
	 * can't match; one failed half doesn't hide the other.
	 */
	async function requestKinds(
		kind: BrowseKind | undefined,
		page: number,
		pathFor: (kind: BrowseKind) => string | null,
		logLabel: string,
		language: string,
	): Promise<BrowseOutcome> {
		const kinds: BrowseKind[] = kind ? [kind] : ["films", "tv"];
		const outcomes = await Promise.all(
			kinds.flatMap((one) => {
				const path = pathFor(one);
				return path ? [requestPage(path, logLabel, language, one)] : [];
			}),
		);
		const [first, second] = outcomes;
		if (!first) {
			return { status: "ok", data: { items: [], page, totalPages: 1 } };
		}
		if (!second) {
			return first;
		}
		if (first.status === "ok" && second.status === "ok") {
			return { status: "ok", data: interleave(first.data, second.data) };
		}
		return first.status === "ok" ? first : second;
	}

	function fetchTrending(
		page: number,
		language: string,
		kind?: BrowseKind,
	): Promise<BrowseOutcome> {
		const scope = kind ? (kind === "films" ? "movie" : "tv") : "all";
		return requestPage(
			`/trending/${scope}/day?page=${encodeURIComponent(String(page))}`,
			"tmdb browse trending",
			language,
			kind,
		);
	}

	function searchMulti(
		query: string,
		page: number,
		language: string,
	): Promise<BrowseOutcome> {
		return requestPage(
			`/search/multi?query=${encodeURIComponent(query)}&page=${encodeURIComponent(String(page))}`,
			"tmdb browse search",
			language,
		);
	}

	return {
		fetchTrending,
		searchMulti,

		/** First `limit` Titles for a half-typed query. */
		suggest: (
			query: string,
			limit: number,
			language: string,
		): Promise<BrowseOutcome<TitleSuggestion[]>> =>
			request(
				`/search/multi?query=${encodeURIComponent(query)}&page=1`,
				"tmdb suggest",
				language,
				(body) =>
					(body.results ?? [])
						.map(mapSuggestItem)
						.filter((item): item is TitleSuggestion => item != null)
						.slice(0, limit),
			),

		/** Text search, optionally within one kind and release year. */
		search: (
			filters: SearchFilters,
			page: number,
			language: string,
		): Promise<BrowseOutcome> => {
			const { query, kind, year } = filters;
			if (!kind && !year) {
				return searchMulti(query, page, language);
			}
			return requestKinds(
				kind,
				page,
				(one) => {
					const params = new URLSearchParams({ query, page: String(page) });
					if (year) {
						params.set(
							one === "films" ? "primary_release_year" : "first_air_date_year",
							String(year),
						);
					}
					return `/search/${one === "films" ? "movie" : "tv"}?${params}`;
				},
				"tmdb browse search",
				language,
			);
		},

		/** Titles by filters; without any (kind aside) it is today's trending. */
		discover: (
			filters: DiscoverFilters,
			page: number,
			language: string,
		): Promise<BrowseOutcome> => {
			if (
				!filters.genre &&
				!filters.years &&
				(filters.sort ?? "popular") === "popular"
			) {
				return fetchTrending(page, language, filters.kind);
			}
			const today = now().toISOString().slice(0, 10);
			return requestKinds(
				filters.kind,
				page,
				(one) => discoverPath(one, filters, page, today),
				"tmdb discover",
				language,
			);
		},
	};
}

export type TmdbBrowse = ReturnType<typeof createTmdbBrowse>;
