import z from "zod";

import type { TitleCardData } from "#/shared/ui/title-card";

import type { SearchMode } from "./search-params";

export type RecentQuery = { query: string; mode: SearchMode };

const QUERIES_KEY = "brotracker.search.queries";
const TITLES_KEY = "brotracker.search.titles";
const MAX_QUERIES = 10;
const MAX_TITLES = 12;

const queriesSchema = z.array(
	z.object({ query: z.string().min(1), mode: z.enum(["titles", "any"]) }),
);
const titlesSchema = z.array(
	z.object({
		titleId: z.string().min(1),
		name: z.string(),
		poster: z.string().nullable(),
		year: z.number().nullable(),
		kind: z.enum(["films", "tv"]),
		rating: z.number().nullable(),
	}),
);

type HistoryStorage = Pick<Storage, "getItem" | "setItem">;

/** Empty when nothing is stored, storage is blocked or its content is broken. */
function load<T>(
	storage: HistoryStorage,
	key: string,
	schema: z.ZodType<T[]>,
): T[] {
	try {
		return schema.parse(JSON.parse(storage.getItem(key) ?? "[]"));
	} catch {
		return [];
	}
}

function save(storage: HistoryStorage, key: string, items: unknown[]): void {
	try {
		storage.setItem(key, JSON.stringify(items));
	} catch {
		// Private mode or a full storage: the page works without history.
	}
}

function isSameQuery(a: RecentQuery, b: RecentQuery): boolean {
	return a.mode === b.mode && a.query.toLowerCase() === b.query.toLowerCase();
}

/** What was searched for in this browser, latest first. */
export function loadQueries(storage: HistoryStorage): RecentQuery[] {
	return load(storage, QUERIES_KEY, queriesSchema);
}

export function rememberQuery(
	storage: HistoryStorage,
	query: RecentQuery,
): void {
	const others = loadQueries(storage).filter((one) => !isSameQuery(one, query));
	save(storage, QUERIES_KEY, [query, ...others].slice(0, MAX_QUERIES));
}

export function forgetQuery(storage: HistoryStorage, query: RecentQuery): void {
	save(
		storage,
		QUERIES_KEY,
		loadQueries(storage).filter((one) => !isSameQuery(one, query)),
	);
}

export function forgetQueries(storage: HistoryStorage): void {
	save(storage, QUERIES_KEY, []);
}

/** Titles opened from the search page, latest first. */
export function loadTitles(storage: HistoryStorage): TitleCardData[] {
	return load(storage, TITLES_KEY, titlesSchema);
}

export function rememberTitle(
	storage: HistoryStorage,
	{ titleId, name, poster, year, kind, rating }: TitleCardData,
): void {
	const others = loadTitles(storage).filter((one) => one.titleId !== titleId);
	save(
		storage,
		TITLES_KEY,
		[{ titleId, name, poster, year, kind, rating }, ...others].slice(
			0,
			MAX_TITLES,
		),
	);
}
