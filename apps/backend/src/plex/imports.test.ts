import { describe, expect, test } from "bun:test";

import type { TitleSchedule } from "../db/title/title-watch.schema";
import { seasonAfter } from "../title/watch/title-schedule";
import { createNextSeason } from "./next-season";
import type { PlexItem, PlexView, WatchlistEntry } from "./plex.types";
import { createWatchlistImport } from "./watchlist-import";

function createHandled() {
	const keys = new Set<string>();
	return {
		filterHandled: async (wanted: string[]) =>
			new Set(wanted.filter((key) => keys.has(key))),
		markHandled: async (added: string[]) => {
			for (const key of added) keys.add(key);
		},
	};
}

describe("watchlist import", () => {
	const entry = (id: string): WatchlistEntry => ({ guid: id, ratingKey: id });

	function setup(list: WatchlistEntry[], owned: string[] = []) {
		const waited: string[] = [];
		const state = { list, failing: new Set<string>() };
		const watchlistImport = createWatchlistImport({
			...createHandled(),
			listWatchlist: async () => state.list,
			resolveTitleId: async ({ ratingKey }) =>
				ratingKey === "unknown" ? null : `tmdb:films:${ratingKey}`,
			listOwnedTitles: async () => new Set(owned),
			wait: async (titleId) => {
				if (state.failing.has(titleId)) throw new Error("TMDB");
				waited.push(titleId);
			},
			onError: () => {},
		});
		return { watchlistImport, waited, state };
	}

	test("only titles added after switching on are waited for, each once", async () => {
		const { watchlistImport, waited, state } = setup([entry("1"), entry("2")]);
		await watchlistImport.seed();
		state.list = [entry("3"), ...state.list];

		expect(await watchlistImport.run()).toEqual({ added: 1 });
		expect(await watchlistImport.run()).toEqual({ added: 0 });
		expect(waited).toEqual(["tmdb:films:3"]);
	});

	test("skips what is there already and what TMDB does not know", async () => {
		const { watchlistImport, waited } = setup(
			[entry("1"), entry("unknown")],
			["tmdb:films:1"],
		);
		await watchlistImport.run();
		expect(waited).toEqual([]);
	});

	test("a failed title is tried again and does not hold up the others", async () => {
		const { watchlistImport, waited, state } = setup([entry("1"), entry("2")]);
		state.failing.add("tmdb:films:1");
		await watchlistImport.run();
		state.failing.clear();
		await watchlistImport.run();
		expect(waited).toEqual(["tmdb:films:2", "tmdb:films:1"]);
	});
});

describe("next season", () => {
	const schedule = (episodes: number[]): TitleSchedule => ({
		fetchedAt: "2026-12-01T00:00:00.000Z",
		status: "Returning Series",
		releaseDate: null,
		digitalDate: null,
		nextEpisode: null,
		lastEpisode: null,
		seasons: episodes.map((count, index) => ({
			number: index + 1,
			episodes: count,
			airDate: null,
		})),
	});
	const views = (
		accountId: number,
		episodes: number[],
		viewedAt = 100,
	): PlexView[] =>
		episodes.map((episode) => ({
			accountId,
			ratingKey: null,
			showKey: "show",
			season: 1,
			episode,
			viewedAt,
		}));

	function setup(seen: PlexView[], seasons = [3, 8], inPlex: number[] = [1]) {
		const waited: Array<[string, number]> = [];
		const state = { seasons };
		const nextSeason = createNextSeason({
			...createHandled(),
			listViews: async () => seen,
			listItems: async () =>
				inPlex.map((season) => ({ showKey: "show", season }) as PlexItem),
			listTitles: async () => [{ ratingKey: "show", titleId: "tmdb:tv:5" }],
			fetchSchedule: async () => schedule(state.seasons),
			seasonAfter,
			waitSeason: async (titleId, season) => {
				waited.push([titleId, season]);
				return true;
			},
			onError: () => {},
		});
		return { nextSeason, waited, state };
	}

	test("a whole season watched by one profile brings the next one, once", async () => {
		const { nextSeason, waited } = setup(views(1, [1, 2, 3]));
		await nextSeason.run(50);
		await nextSeason.run(50);
		expect(waited).toEqual([["tmdb:tv:5", 2]]);
	});

	test("two profiles halfway through do not make a whole", async () => {
		const { nextSeason, waited } = setup([
			...views(1, [1, 2]),
			...views(2, [2, 3]),
		]);
		await nextSeason.run(50);
		expect(waited).toEqual([]);
	});

	test("seasons finished before switching on do not count", async () => {
		const { nextSeason, waited } = setup(views(1, [1, 2, 3]));
		await nextSeason.run(101);
		expect(waited).toEqual([]);
	});

	test("a season announced later is still picked up", async () => {
		const { nextSeason, waited, state } = setup(views(1, [1, 2, 3]), [3]);
		await nextSeason.run(50);
		expect(waited).toEqual([]);
		state.seasons = [3, 8];
		await nextSeason.run(50);
		expect(waited).toEqual([["tmdb:tv:5", 2]]);
	});

	test("a season that is in Plex already is not waited for", async () => {
		const { nextSeason, waited } = setup(views(1, [1, 2, 3]), [3, 8], [1, 2]);
		await nextSeason.run(50);
		expect(waited).toEqual([]);
	});
});
