import { yearFromDate } from "../tmdb/dates";
import type { TitleKind, TitleSimilarItem } from "./title.types";
import { posterUrl, profileUrl, type TmdbCollectionRef } from "./tmdb-meta";

/** Directors (or creators) and leads whose other work is shown. */
const MAX_LEADERS = 2;
const MAX_ACTORS = 4;
const MAX_SHARED = 18;
/** Works with several of these people come first, but must not crowd out the rest. */
const MAX_LEADING_MULTI = 3;
/** Filters out fan shorts and unreleased entries nobody has seen. */
const MIN_VOTES = 20;

const AUTHOR_JOBS = new Set(["Director", "Creator", "Writer", "Screenplay"]);
/** TMDB genres that list people as guests, not as cast: news, talk shows, reality. */
const GUEST_GENRES = new Set([10763, 10767, 10764]);
const DOCUMENTARY_GENRE = 99;
const SELF_ROLE = /^(?:self|himself|herself|themselves)\b/i;

export type RelatedPersonRole = "director" | "creator" | "actor";

export type RelatedPerson = {
	id: number;
	name: string;
	role: RelatedPersonRole;
	profileUrl: string | null;
};

export type SharedTitle = TitleSimilarItem & {
	/** Which of the `people` worked on it, in `people` order. */
	personIds: number[];
};

export type RelatedTitles = {
	/** The film's franchise in release order, the film itself included. */
	collection: { name: string; parts: TitleSimilarItem[] } | null;
	people: RelatedPerson[];
	/** Other work of `people`, most telling first. */
	shared: SharedTitle[];
};

export type RelatedOutcome =
	| { status: "ok"; data: RelatedTitles }
	| { status: "unavailable" }
	| { status: "error" };

type TmdbPersonRef = {
	id?: number;
	name: string;
	job?: string;
	profile_path?: string | null;
};

export type TmdbRelatedSource = {
	belongs_to_collection?: TmdbCollectionRef | null;
	created_by?: TmdbPersonRef[];
	credits?: { cast?: TmdbPersonRef[]; crew?: TmdbPersonRef[] };
};

type TmdbWork = {
	id?: number;
	media_type?: string;
	title?: string;
	name?: string;
	release_date?: string;
	first_air_date?: string;
	poster_path?: string | null;
	vote_average?: number;
	vote_count?: number;
	genre_ids?: number[];
	character?: string;
	job?: string;
};

export type TmdbCollection = { name?: string; parts?: TmdbWork[] };
export type TmdbPersonWorks = { cast?: TmdbWork[]; crew?: TmdbWork[] };

export type RelatedDeps = {
	/** GETs a TMDB path; `null` on failure. */
	fetchJson: <T>(path: string, language: string) => Promise<T | null>;
	isConfigured: () => Promise<boolean>;
};

function toItem(work: TmdbWork, fallbackKind: TitleKind | null) {
	const kind: TitleKind | null =
		work.media_type === "tv"
			? "tv"
			: work.media_type === "movie"
				? "films"
				: fallbackKind;
	const name = (kind === "tv" ? work.name : work.title)?.trim();
	if (work.id == null || !kind || !name) {
		return null;
	}
	return {
		titleId: `tmdb:${kind}:${work.id}`,
		kind,
		name,
		poster: posterUrl(work.poster_path),
		year: yearFromDate(kind === "tv" ? work.first_air_date : work.release_date),
		rating:
			work.vote_average != null && work.vote_average > 0
				? work.vote_average
				: null,
	} satisfies TitleSimilarItem;
}

/** Franchise parts by release date; announced parts without a date go last. */
export function parseCollection(
	collection: TmdbCollection | null,
): RelatedTitles["collection"] {
	const parts = [...(collection?.parts ?? [])]
		.sort((a, b) =>
			(a.release_date || "9999").localeCompare(b.release_date || "9999"),
		)
		.flatMap((part) => toItem(part, "films") ?? []);
	return parts.length > 1 ? { name: collection?.name ?? "", parts } : null;
}

/** The people a Title is known by: its director or creators, then the leads. */
export function pickKeyPeople(source: TmdbRelatedSource): RelatedPerson[] {
	const people = new Map<number, RelatedPerson>();
	const add = (
		refs: TmdbPersonRef[],
		role: RelatedPersonRole,
		limit: number,
	) => {
		let added = 0;
		for (const ref of refs) {
			if (added >= limit) {
				return;
			}
			if (ref.id == null || people.has(ref.id)) {
				continue;
			}
			people.set(ref.id, {
				id: ref.id,
				name: ref.name,
				role,
				profileUrl: profileUrl(ref.profile_path),
			});
			added += 1;
		}
	};

	const directors = (source.credits?.crew ?? []).filter(
		(member) => member.job === "Director",
	);
	add(source.created_by ?? [], "creator", MAX_LEADERS);
	if (people.size === 0) {
		add(directors, "director", MAX_LEADERS);
	}
	add(source.credits?.cast ?? [], "actor", MAX_ACTORS);
	return [...people.values()];
}

/** Real parts and authored work only: no talk shows, award nights or "as himself". */
function realWorks(works: TmdbPersonWorks | null): TmdbWork[] {
	const isReal = (work: TmdbWork) =>
		(work.vote_count ?? 0) >= MIN_VOTES &&
		!(work.genre_ids ?? []).some((genre) => GUEST_GENRES.has(genre));
	const acted = (works?.cast ?? []).filter(
		(work) =>
			isReal(work) &&
			!SELF_ROLE.test(work.character ?? "") &&
			!(work.genre_ids ?? []).includes(DOCUMENTARY_GENRE),
	);
	const authored = (works?.crew ?? []).filter(
		(work) => isReal(work) && AUTHOR_JOBS.has(work.job ?? ""),
	);
	return [...acted, ...authored];
}

/**
 * Orders the other work of a Title's people. A few works that share several
 * of them lead; after that every person gets their best-known work in turn,
 * so the first screen of the graph shows something for everyone.
 */
export function rankSharedTitles(
	people: RelatedPerson[],
	worksByPerson: Map<number, TmdbPersonWorks | null>,
	excludedTitleIds: Set<string>,
): SharedTitle[] {
	type Candidate = { item: SharedTitle; votes: number };
	const candidates = new Map<string, Candidate>();
	for (const person of people) {
		for (const work of realWorks(worksByPerson.get(person.id) ?? null)) {
			const item = toItem(work, null);
			if (!item || excludedTitleIds.has(item.titleId)) {
				continue;
			}
			const known = candidates.get(item.titleId);
			if (!known) {
				candidates.set(item.titleId, {
					item: { ...item, personIds: [person.id] },
					votes: work.vote_count ?? 0,
				});
			} else if (!known.item.personIds.includes(person.id)) {
				known.item.personIds.push(person.id);
			}
		}
	}

	const byVotes = [...candidates.values()].sort((a, b) => b.votes - a.votes);
	const picked = new Set<Candidate>(
		byVotes
			.filter(({ item }) => item.personIds.length > 1)
			.sort((a, b) => b.item.personIds.length - a.item.personIds.length)
			.slice(0, MAX_LEADING_MULTI),
	);

	const coverage = new Map(people.map((person) => [person.id, 0]));
	const cover = ({ item }: Candidate) => {
		for (const id of item.personIds) {
			coverage.set(id, (coverage.get(id) ?? 0) + 1);
		}
	};
	picked.forEach(cover);

	while (picked.size < MAX_SHARED) {
		const next = people
			.map((person) => ({
				count: coverage.get(person.id) ?? 0,
				candidate: byVotes.find(
					(entry) =>
						!picked.has(entry) && entry.item.personIds.includes(person.id),
				),
			}))
			.filter((entry) => entry.candidate !== undefined)
			.sort((a, b) => a.count - b.count)[0]?.candidate;
		if (!next) {
			break;
		}
		picked.add(next);
		cover(next);
	}

	return [...picked].map(({ item }) => item);
}

/** Everything a TMDB Title is connected to: its franchise and its people's other work. */
export function createRelatedTitles(deps: RelatedDeps) {
	return {
		async get(input: {
			kind: TitleKind;
			tmdbId: number;
			language: string;
		}): Promise<RelatedOutcome> {
			if (!(await deps.isConfigured())) {
				return { status: "unavailable" };
			}
			const { language } = input;
			const segment = input.kind === "films" ? "movie" : "tv";
			const source = await deps.fetchJson<TmdbRelatedSource>(
				`/${segment}/${input.tmdbId}?append_to_response=credits`,
				language,
			);
			if (!source) {
				return { status: "error" };
			}

			const people = pickKeyPeople(source);
			const collectionId = source.belongs_to_collection?.id;
			const [collection, works] = await Promise.all([
				collectionId != null
					? deps
							.fetchJson<TmdbCollection>(
								`/collection/${collectionId}`,
								language,
							)
							.then(parseCollection)
					: null,
				Promise.all(
					people.map(
						async (person) =>
							[
								person.id,
								await deps.fetchJson<TmdbPersonWorks>(
									`/person/${person.id}/combined_credits`,
									language,
								),
							] as const,
					),
				),
			]);

			const excluded = new Set([
				`tmdb:${input.kind}:${input.tmdbId}`,
				...(collection?.parts ?? []).map((part) => part.titleId),
			]);
			const shared = rankSharedTitles(people, new Map(works), excluded);
			const linked = new Set(shared.flatMap((item) => item.personIds));
			return {
				status: "ok",
				data: {
					collection,
					people: people.filter((person) => linked.has(person.id)),
					shared,
				},
			};
		},
	};
}
