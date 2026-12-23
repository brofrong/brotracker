import type { AppRouter } from "@brotracker/backend/appRouter";
import type { inferRouterInputs } from "@trpc/server";
import z from "zod";

type DiscoverInput = inferRouterInputs<AppRouter>["title"]["discover"];

export type BrowseKind = NonNullable<DiscoverInput["kind"]>;
export type BrowseGenre = NonNullable<DiscoverInput["genre"]>;
export type BrowseSort = NonNullable<DiscoverInput["sort"]>;
export type BrowseDecade = `${number}s`;
export type BrowseYear = number | BrowseDecade;

/** Every genre; `false` = TMDB has it for films only. */
const GENRE_HAS_SERIES: Record<BrowseGenre, boolean> = {
	action: true,
	adventure: true,
	animation: true,
	comedy: true,
	crime: true,
	documentary: true,
	drama: true,
	family: true,
	fantasy: true,
	history: false,
	horror: false,
	mystery: true,
	romance: false,
	scifi: true,
	thriller: false,
	war: true,
	western: true,
};

const ALL_GENRES = Object.keys(GENRE_HAS_SERIES) as BrowseGenre[];

export const SORTS = [
	"popular",
	"rating",
	"newest",
] as const satisfies readonly BrowseSort[];

const OLDEST_YEAR = 1950;

const decadeSchema = z.custom<BrowseDecade>(
	(value) => typeof value === "string" && /^(?:19|20)\d0s$/.test(value),
);

/** `/title` search params; an unknown value is dropped, not an error page. */
export const browseSearchSchema = z.object({
	// `?q=1917` reaches the route as a number.
	q: z.coerce.string().optional().catch(undefined),
	kind: z.enum(["films", "tv"]).optional().catch(undefined),
	genre: z
		.enum(ALL_GENRES as [BrowseGenre, ...BrowseGenre[]])
		.optional()
		.catch(undefined),
	year: z
		.union([z.number().int().min(1870).max(2100), decadeSchema])
		.optional()
		.catch(undefined),
	sort: z.enum(SORTS).optional().catch(undefined),
});

export type BrowseFilters = z.infer<typeof browseSearchSchema>;

export function genresFor(kind: BrowseKind | undefined): BrowseGenre[] {
	return kind === "tv"
		? ALL_GENRES.filter((genre) => GENRE_HAS_SERIES[genre])
		: ALL_GENRES;
}

export function yearRange(
	year: BrowseYear | undefined,
): { from: number; to: number } | undefined {
	if (year === undefined) {
		return undefined;
	}
	if (typeof year === "number") {
		return { from: year, to: year };
	}
	const from = Number.parseInt(year, 10);
	return { from, to: from + 9 };
}

/** Choices of the year filter, newest first. */
export function yearsFor(currentYear: number): {
	decades: BrowseDecade[];
	years: number[];
} {
	const decades: BrowseDecade[] = [];
	const newest = Math.floor(currentYear / 10) * 10;
	for (let decade = newest; decade >= OLDEST_YEAR; decade -= 10) {
		decades.push(`${decade}s`);
	}
	const years = Array.from(
		{ length: currentYear - OLDEST_YEAR + 1 },
		(_, i) => currentYear - i,
	);
	return { decades, years };
}

/** Switches the kind; a genre the kind doesn't have goes with it. */
export function withKind(
	filters: BrowseFilters,
	kind: BrowseKind | undefined,
): BrowseFilters {
	const { genre } = filters;
	return {
		...filters,
		kind,
		genre: genre && genresFor(kind).includes(genre) ? genre : undefined,
	};
}

/**
 * Starts (or, when empty, leaves) a text search. TMDB text search knows only
 * the kind and one release year, so the other filters are dropped.
 */
export function withQuery(
	filters: BrowseFilters,
	query: string,
): BrowseFilters {
	const { q: _q, ...rest } = filters;
	const q = query.trim();
	if (!q) {
		return rest;
	}
	return {
		q,
		...(rest.kind ? { kind: rest.kind } : {}),
		...(typeof rest.year === "number" ? { year: rest.year } : {}),
	};
}

export function searchInput(filters: BrowseFilters) {
	const query = filters.q?.trim();
	if (!query) {
		return null;
	}
	return {
		query,
		kind: filters.kind,
		year: typeof filters.year === "number" ? filters.year : undefined,
	};
}

export function discoverInput(filters: BrowseFilters) {
	return {
		kind: filters.kind,
		genre: filters.genre,
		years: yearRange(filters.year),
		sort: filters.sort,
	};
}

export function hasActiveFilters(filters: BrowseFilters): boolean {
	return Boolean(filters.kind || filters.genre || filters.year || filters.sort);
}
