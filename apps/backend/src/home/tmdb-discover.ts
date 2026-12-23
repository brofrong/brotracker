import { fetchWithProxy } from "../http/fetch-with-proxy";
import type { TmdbCredentials } from "../settings/provider-settings";
import {
	type BrowseCard,
	mapBrowseItem,
	type TmdbBrowseItem,
} from "../tmdb/browse";
import { logger } from "../utils/logger";
import { createStaleCache } from "../utils/stale-cache";

const TMDB_BASE = "https://api.themoviedb.org/3";
const BACKDROP_BASE = "https://image.tmdb.org/t/p/w1280";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const REQUEST_TIMEOUT_MS = 8_000;
const FEED_SIZE = 20;
/** Enough translated titles to fill a wide screen and scroll a bit. */
const MIN_TRANSLATED = 10;
const SPOTLIGHT_SIZE = 5;

/** Talk shows, news, reality and soaps flood TMDB's series lists. */
const NOISY_TV_GENRES = "10767,10763,10764,10766";
/** TMDB release types: 2|3 = theatrical, 4|5 = digital and physical. */
const THEATRICAL = "2|3";
const HOME_RELEASE = "4|5";

export const FEED_IDS = [
	"trendingDay",
	"trendingWeek",
	"filmsCinema",
	"filmsDigital",
	"seriesNew",
	"seriesOnAir",
	"filmsSoon",
	"seriesSoon",
] as const;

export type FeedId = (typeof FEED_IDS)[number];

export type DiscoverItem = BrowseCard & {
	/** First release or air date, YYYY-MM-DD. */
	releaseDate: string | null;
};

export type SpotlightItem = DiscoverItem & {
	/** Position in the trending list, from 1; places without a picture or a description are skipped. */
	place: number;
	backdrop: string;
	overview: string;
	genres: string[];
};

export type FeedEnvelope =
	| { status: "ok"; items: DiscoverItem[] }
	| { status: "empty" }
	| { status: "error" };

export type DiscoverResult =
	/** No TMDB key in settings. */
	| { status: "unavailable" }
	| {
			status: "ok";
			/** Trending titles for the big block on top; empty when there is nothing to show. */
			spotlight: SpotlightItem[];
			feeds: Record<FeedId, FeedEnvelope>;
	  };

export type DiscoverDeps = {
	resolveCredentials: () => Promise<TmdbCredentials | undefined>;
	fetchJson?: (url: string, proxyUrl: string | null) => Promise<Response>;
	now?: () => number;
	timeoutMs?: number;
};

type TmdbRow = TmdbBrowseItem & {
	overview?: string;
	backdrop_path?: string | null;
	genre_ids?: number[];
};

type FeedRow = {
	item: DiscoverItem;
	backdrop: string | null;
	overview: string;
	genreIds: number[];
};

type FeedQuery = {
	path: string;
	params?: Record<string, string>;
	pages?: number;
	/** Media type of rows that don't carry one (every `/discover` list). */
	mediaType?: "movie" | "tv";
	/**
	 * `rank` keeps TMDB's own order (default), `translated` puts titles that have
	 * a description in the user's language first (alone if there are enough), `calendar` does that and then
	 * sorts the picked ones soonest first.
	 */
	order?: "rank" | "translated" | "calendar";
};

function feedQuery(feed: FeedId, nowMs: number): FeedQuery {
	const day = (offset: number) =>
		new Date(nowMs + offset * DAY_MS).toISOString().slice(0, 10);
	const films = (params: Record<string, string>): FeedQuery => ({
		path: "/discover/movie",
		params: { sort_by: "popularity.desc", ...params },
		mediaType: "movie",
		order: "translated",
	});
	const series = (params: Record<string, string>): FeedQuery => ({
		path: "/discover/tv",
		params: {
			sort_by: "popularity.desc",
			without_genres: NOISY_TV_GENRES,
			...params,
		},
		mediaType: "tv",
		order: "translated",
	});

	switch (feed) {
		case "trendingDay":
			return { path: "/trending/all/day" };
		case "trendingWeek":
			return { path: "/trending/all/week" };
		case "filmsCinema":
			return films({
				with_release_type: THEATRICAL,
				"primary_release_date.gte": day(-60),
				"primary_release_date.lte": day(0),
			});
		case "filmsDigital":
			// `release_date` + `region` filter by the digital date itself; the
			// primary date keeps re-releases of old films out.
			return films({
				with_release_type: HOME_RELEASE,
				region: "US",
				"release_date.gte": day(-60),
				"release_date.lte": day(0),
				"primary_release_date.gte": day(-365),
			});
		case "seriesNew":
			return series({
				"first_air_date.gte": day(-90),
				"first_air_date.lte": day(0),
			});
		case "seriesOnAir":
			// The vote floor drops local dailies nobody outside their country knows.
			return series({
				"air_date.gte": day(-7),
				"air_date.lte": day(7),
				"vote_count.gte": "300",
			});
		case "filmsSoon":
			return {
				...films({
					"primary_release_date.gte": day(1),
					"primary_release_date.lte": day(180),
				}),
				order: "calendar",
			};
		case "seriesSoon":
			return {
				...series({
					"first_air_date.gte": day(1),
					"first_air_date.lte": day(180),
				}),
				// Many upcoming series have no translation yet; look deeper for ones that do.
				pages: 2,
				order: "calendar",
			};
	}
}

function toFeedRow(
	row: TmdbRow,
	mediaType: string | undefined,
): FeedRow | null {
	const card = mapBrowseItem({
		...row,
		media_type: row.media_type ?? mediaType,
	});
	if (!card) {
		return null;
	}
	return {
		item: {
			...card,
			releaseDate: row.release_date || row.first_air_date || null,
		},
		backdrop: row.backdrop_path ? `${BACKDROP_BASE}${row.backdrop_path}` : null,
		overview: row.overview?.trim() ?? "",
		genreIds: row.genre_ids ?? [],
	};
}

/** Drops repeats and posterless rows, orders the rest and cuts to one carousel. */
function arrange(rows: FeedRow[], order: FeedQuery["order"]): FeedRow[] {
	const seen = new Set<string>();
	const usable = rows.filter(({ item }) => {
		if (!item.poster || seen.has(item.titleId)) {
			return false;
		}
		seen.add(item.titleId);
		return true;
	});
	if (!order || order === "rank") {
		return usable.slice(0, FEED_SIZE);
	}
	// TMDB leaves the description empty when the title isn't translated. Such
	// titles only fill up a list that would be too short without them.
	const translated = usable.filter((row) => row.overview);
	const top = (
		translated.length >= MIN_TRANSLATED
			? translated
			: [...translated, ...usable.filter((row) => !row.overview)]
	).slice(0, FEED_SIZE);
	if (order === "translated") {
		return top;
	}
	return top.sort((a, b) =>
		(a.item.releaseDate ?? "").localeCompare(b.item.releaseDate ?? ""),
	);
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promise,
			new Promise<never>((_, reject) => {
				timer = setTimeout(
					() => reject(new Error(`No answer in ${ms} ms`)),
					ms,
				);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Everything Home shows from TMDB. Lists are cached per language, so opening
 * Home doesn't call TMDB each time, and each list fails on its own.
 */
export function createDiscover(deps: DiscoverDeps) {
	const now = deps.now ?? Date.now;
	const timeoutMs = deps.timeoutMs ?? REQUEST_TIMEOUT_MS;
	const fetchJson =
		deps.fetchJson ??
		((url, proxyUrl) =>
			fetchWithProxy(url, {
				headers: { Accept: "application/json" },
				proxyUrl,
			}));

	const feeds = createStaleCache<FeedRow[]>({
		ttlMs: HOUR_MS,
		maxStaleMs: DAY_MS,
		retryMs: 60_000,
		now,
	});
	const genres = createStaleCache<Map<number, string>>({
		ttlMs: 7 * DAY_MS,
		maxStaleMs: 30 * DAY_MS,
		retryMs: 60_000,
		now,
	});

	async function request<T>(
		credentials: TmdbCredentials,
		path: string,
		params: Record<string, string>,
	): Promise<T> {
		const query = new URLSearchParams({
			...params,
			api_key: credentials.apiKey,
		});
		const load = async () => {
			const response = await fetchJson(
				`${TMDB_BASE}${path}?${query}`,
				credentials.proxyUrl,
			);
			if (!response.ok) {
				throw new Error(`TMDB answered ${response.status}`);
			}
			return (await response.json()) as T;
		};
		return withTimeout(load(), timeoutMs);
	}

	async function loadFeed(
		credentials: TmdbCredentials,
		feed: FeedId,
		language: string,
	): Promise<FeedRow[]> {
		const query = feedQuery(feed, now());
		const pages = await Promise.all(
			Array.from({ length: query.pages ?? 1 }, (_, index) =>
				request<{ results?: TmdbRow[] }>(credentials, query.path, {
					...query.params,
					language,
					page: String(index + 1),
				}),
			),
		);
		const rows = pages
			.flatMap((page) => page.results ?? [])
			.map((row) => toFeedRow(row, query.mediaType))
			.filter((row): row is FeedRow => row !== null);
		return arrange(rows, query.order);
	}

	async function loadGenres(
		credentials: TmdbCredentials,
		language: string,
	): Promise<Map<number, string>> {
		const lists = await Promise.all(
			["movie", "tv"].map((kind) =>
				request<{ genres?: { id: number; name: string }[] }>(
					credentials,
					`/genre/${kind}/list`,
					{ language },
				),
			),
		);
		return new Map(
			lists
				.flatMap((list) => list.genres ?? [])
				.map((genre) => [genre.id, genre.name]),
		);
	}

	/** `null` = the list could not be loaded and there is no earlier copy. */
	async function readFeed(
		credentials: TmdbCredentials,
		feed: FeedId,
		language: string,
	): Promise<FeedRow[] | null> {
		try {
			return await feeds.get(`${feed}:${language}`, () =>
				loadFeed(credentials, feed, language).catch((err: unknown) => {
					logger.warn(
						{ feed, err: err instanceof Error ? err.message : String(err) },
						"Home: TMDB list failed",
					);
					throw err;
				}),
			);
		} catch {
			return null;
		}
	}

	function toSpotlight(
		rows: FeedRow[],
		names: Map<number, string>,
	): SpotlightItem[] {
		return rows
			.flatMap(({ item, backdrop, overview, genreIds }, index) =>
				backdrop && overview
					? [
							{
								...item,
								place: index + 1,
								backdrop,
								overview,
								genres: genreIds.flatMap((id) => names.get(id) ?? []),
							},
						]
					: [],
			)
			.slice(0, SPOTLIGHT_SIZE);
	}

	return async (language: string): Promise<DiscoverResult> => {
		const credentials = await deps.resolveCredentials();
		if (!credentials) {
			return { status: "unavailable" };
		}

		const [genreNames, ...loaded] = await Promise.all([
			// Genres only decorate the spotlight; it works without them.
			genres
				.get(language, () => loadGenres(credentials, language))
				.catch(() => new Map<number, string>()),
			...FEED_IDS.map((feed) => readFeed(credentials, feed, language)),
		]);
		const rowsByFeed = new Map(
			FEED_IDS.map((feed, index) => [feed, loaded[index] ?? null]),
		);

		const envelopes = Object.fromEntries(
			FEED_IDS.map((feed): [FeedId, FeedEnvelope] => {
				const rows = rowsByFeed.get(feed);
				if (!rows) {
					return [feed, { status: "error" }];
				}
				return rows.length === 0
					? [feed, { status: "empty" }]
					: [feed, { status: "ok", items: rows.map((row) => row.item) }];
			}),
		) as Record<FeedId, FeedEnvelope>;

		const day = toSpotlight(rowsByFeed.get("trendingDay") ?? [], genreNames);
		return {
			status: "ok",
			spotlight:
				day.length > 0
					? day
					: toSpotlight(rowsByFeed.get("trendingWeek") ?? [], genreNames),
			feeds: envelopes,
		};
	};
}

export type Discover = ReturnType<typeof createDiscover>;
