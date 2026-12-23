import { yearFromDate } from "../tmdb/dates";
import type { PersonCredit, PersonView } from "./person.types";

const PROFILE_BASE = "https://image.tmdb.org/t/p/h632";
const POSTER_BASE = "https://image.tmdb.org/t/p/w342";

type TmdbPersonDetails = {
	name?: string;
	biography?: string | null;
	birthday?: string | null;
	deathday?: string | null;
	place_of_birth?: string | null;
	known_for_department?: string | null;
	profile_path?: string | null;
};

type TmdbCombinedCredit = {
	id?: number;
	media_type?: string;
	title?: string;
	name?: string;
	character?: string;
	poster_path?: string | null;
	release_date?: string;
	first_air_date?: string;
	vote_average?: number;
	vote_count?: number;
	genre_ids?: number[];
	job?: string;
};

type TmdbCombinedCredits = {
	cast?: TmdbCombinedCredit[];
	crew?: TmdbCombinedCredit[];
};

const KEY_JOBS = new Set([
	"Director",
	"Creator",
	"Writer",
	"Screenplay",
	"Producer",
	"Executive Producer",
	"Director of Photography",
	"Original Music Composer",
	"Editor",
]);
/** TMDB genres that list people as guests: news, reality, talk shows. */
const GUEST_GENRES = new Set([10763, 10764, 10767]);
const SELF_ROLE = /^(?:self|himself|herself|themselves)\b/i;

export function parsePersonDetails(
	details: TmdbPersonDetails,
): Omit<PersonView, "credits"> {
	return {
		name: details.name ?? "",
		biography: details.biography?.trim() || null,
		birthday: details.birthday || null,
		deathday: details.deathday || null,
		placeOfBirth: details.place_of_birth || null,
		knownForDepartment: details.known_for_department || null,
		profileUrl: details.profile_path
			? `${PROFILE_BASE}${details.profile_path}`
			: null,
	};
}

function creditDate(credit: TmdbCombinedCredit): string | undefined {
	return credit.media_type === "tv"
		? credit.first_air_date
		: credit.release_date;
}

function creditName(credit: TmdbCombinedCredit): string | undefined {
	return credit.media_type === "tv" ? credit.name : credit.title;
}

function isGuestAppearance(credit: TmdbCombinedCredit): boolean {
	return (
		SELF_ROLE.test(credit.character?.trim() ?? "") ||
		(credit.genre_ids ?? []).some((genre) => GUEST_GENRES.has(genre))
	);
}

function toCredit(credit: TmdbCombinedCredit): PersonCredit | null {
	const kind = credit.media_type === "tv" ? "tv" : "films";
	const name = creditName(credit)?.trim();
	if (credit.id == null || !name) {
		return null;
	}
	return {
		titleId: `tmdb:${kind}:${credit.id}`,
		kind,
		name,
		character: credit.character?.trim() || null,
		jobs: [],
		poster: credit.poster_path ? `${POSTER_BASE}${credit.poster_path}` : null,
		year: yearFromDate(creditDate(credit)),
		rating:
			credit.vote_average != null && credit.vote_average > 0
				? Math.round(credit.vote_average * 10) / 10
				: null,
		voteCount: credit.vote_count ?? 0,
		isGuest: false,
	};
}

/**
 * The whole filmography, newest first, one entry per title: TMDB repeats a
 * title for every role and job, so roles and key crew jobs are merged.
 */
export function parsePersonCredits(
	response: TmdbCombinedCredits | null,
): PersonCredit[] {
	const byTitle = new Map<string, PersonCredit>();

	for (const raw of response?.cast ?? []) {
		const credit = toCredit(raw);
		if (!credit) {
			continue;
		}
		const isGuest = isGuestAppearance(raw);
		const known = byTitle.get(credit.titleId);
		if (!known) {
			byTitle.set(credit.titleId, { ...credit, isGuest });
			continue;
		}
		if (
			credit.character &&
			!known.character?.split(" / ").includes(credit.character)
		) {
			known.character = known.character
				? `${known.character} / ${credit.character}`
				: credit.character;
		}
		known.isGuest &&= isGuest;
	}

	for (const raw of response?.crew ?? []) {
		if (!raw.job || !KEY_JOBS.has(raw.job)) {
			continue;
		}
		const credit = toCredit(raw);
		if (!credit) {
			continue;
		}
		const known = byTitle.get(credit.titleId) ?? credit;
		byTitle.set(credit.titleId, known);
		if (!known.jobs.includes(raw.job)) {
			known.jobs.push(raw.job);
		}
		known.isGuest = false;
	}

	return [...byTitle.values()].sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
}

export type { TmdbCombinedCredits, TmdbPersonDetails };
