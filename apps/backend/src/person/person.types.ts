/** Matches RuTracker MediaType / app domain: films | tv. */
export type PersonCreditKind = "films" | "tv";

export type PersonCredit = {
	titleId: string;
	kind: PersonCreditKind;
	name: string;
	character: string | null;
	/** Key crew jobs on this title (TMDB names: "Director", "Writer", …). */
	jobs: string[];
	poster: string | null;
	year: number | null;
	rating: number | null;
	/** How many people rated it — a steadier sign of "well known" than TMDB popularity. */
	voteCount: number;
	/** Talk shows, news and "as himself" appearances rather than a part. */
	isGuest: boolean;
};

export type PersonView = {
	name: string;
	biography: string | null;
	birthday: string | null;
	deathday: string | null;
	placeOfBirth: string | null;
	knownForDepartment: string | null;
	profileUrl: string | null;
	credits: PersonCredit[];
};

export type FetchPersonOutcome =
	| { status: "ok"; person: PersonView }
	| { status: "unavailable" }
	| { status: "error" };

export type PersonDeps = {
	fetchPerson: (
		tmdbId: number,
		language: string,
	) => Promise<FetchPersonOutcome>;
};
