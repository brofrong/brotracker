export type Credit = {
	titleId: string;
	kind: "films" | "tv";
	name: string;
	character: string | null;
	jobs: string[];
	poster: string | null;
	year: number | null;
	rating: number | null;
	voteCount: number;
	isGuest: boolean;
};

export const FILMOGRAPHY_SORTS = ["known", "new", "old", "rating"] as const;
export type FilmographySort = (typeof FILMOGRAPHY_SORTS)[number];

export const FILMOGRAPHY_KINDS = ["all", "films", "tv"] as const;
export type FilmographyKind = (typeof FILMOGRAPHY_KINDS)[number];

export const FILMOGRAPHY_ROLES = ["all", "cast", "crew"] as const;
export type FilmographyRole = (typeof FILMOGRAPHY_ROLES)[number];

export type FilmographyFilters = {
	sort: FilmographySort;
	kind: FilmographyKind;
	role: FilmographyRole;
	/** Only titles already in the downloads. */
	library: boolean;
	/** Also talk shows and appearances as oneself. */
	guests: boolean;
};

export const DEFAULT_FILTERS: FilmographyFilters = {
	sort: "known",
	kind: "all",
	role: "all",
	library: false,
	guests: false,
};

/** A high average from a handful of votes says little: pull it towards the TMDB mean. */
const MEAN_RATING = 6.5;
const PRIOR_VOTES = 200;

function weightedRating(credit: Credit): number {
	return (
		((credit.rating ?? 0) * credit.voteCount + MEAN_RATING * PRIOR_VOTES) /
		(credit.voteCount + PRIOR_VOTES)
	);
}

const COMPARE: Record<FilmographySort, (a: Credit, b: Credit) => number> = {
	known: (a, b) => b.voteCount - a.voteCount,
	// Announced work without a year is the newest there is.
	new: (a, b) => (b.year ?? 9999) - (a.year ?? 9999),
	old: (a, b) => (a.year ?? 9999) - (b.year ?? 9999),
	rating: (a, b) => weightedRating(b) - weightedRating(a),
};

export function filterFilmography(
	credits: Credit[],
	filters: FilmographyFilters,
	isInLibrary: (titleId: string) => boolean,
): Credit[] {
	return credits
		.filter(
			(credit) =>
				(filters.kind === "all" || credit.kind === filters.kind) &&
				(filters.role === "all" ||
					(filters.role === "crew"
						? credit.jobs.length > 0
						: isActing(credit))) &&
				(filters.guests || !credit.isGuest) &&
				(!filters.library || isInLibrary(credit.titleId)),
		)
		.sort(COMPARE[filters.sort]);
}

/** Cast credits; an entry known only for a crew job is not acting. */
function isActing(credit: Credit): boolean {
	return credit.character !== null || credit.jobs.length === 0;
}

export function filmographyStats(
	credits: Credit[],
	isInLibrary: (titleId: string) => boolean,
) {
	const own = credits.filter((credit) => !credit.isGuest);
	return {
		films: own.filter((credit) => credit.kind === "films").length,
		tv: own.filter((credit) => credit.kind === "tv").length,
		library: credits.filter((credit) => isInLibrary(credit.titleId)).length,
		guests: credits.length - own.length,
		hasBothRoles:
			own.some(isActing) && own.some((credit) => credit.jobs.length > 0),
	};
}

/** Full years between two `YYYY-MM-DD` dates. */
export function ageAt(birthday: string, at: string): number | null {
	const [by, bm, bd] = birthday.split("-").map(Number);
	const [y, m, d] = at.split("-").map(Number);
	if (!by || !bm || !bd || !y || !m || !d) {
		return null;
	}
	return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}
