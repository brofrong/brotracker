import { describe, expect, test } from "bun:test";

import type { TopicLiveTorrent } from "../title.types";
import {
	NO_WATCH_DETAILS,
	type RecordWatchEventInput,
	type TitleWatchRecord,
} from "./check-topic-now";
import { type CompletionDeps, createCompletion } from "./completion";
import type { PackFacts } from "./pack-progress";
import type { TitleSchedule } from "./title-schedule";

const NOW = "2026-12-23T12:00:00.000Z";
const TOPIC = "https://rutracker.org/forum/viewtopic.php?t=100";

const record = (
	overrides: Partial<TitleWatchRecord> = {},
): TitleWatchRecord => ({
	id: "w1",
	topicUrl: TOPIC,
	titleId: "tmdb:tv:1",
	kind: "tv",
	watch: "tracking",
	source: "manual",
	season: 1,
	titleName: "Шоу",
	poster: null,
	year: 2020,
	size: 1,
	registeredAt: null,
	contentHash: "abc",
	qbHash: "h1",
	lastCheckedAt: null,
	lastChangedAt: null,
	lastError: null,
	waitingOutcome: null,
	waitingOutcomeDetail: null,
	...NO_WATCH_DETAILS,
	createdAt: "2026-01-01T00:00:00.000Z",
	...overrides,
});

const film = (overrides: Partial<TitleWatchRecord> = {}) =>
	record({
		titleId: "tmdb:films:1",
		kind: "films",
		season: null,
		...overrides,
	});

const schedule = (
	status: string | null,
	overrides: Partial<TitleSchedule> = {},
): TitleSchedule => ({
	fetchedAt: NOW,
	status,
	releaseDate: null,
	digitalDate: null,
	nextEpisode: null,
	lastEpisode: null,
	seasons: [{ number: 1, episodes: 3, airDate: "2020-01-01" }],
	...overrides,
});

const transfer = (
	overrides: Partial<TopicLiveTorrent> = {},
): TopicLiveTorrent => ({
	hash: "h1",
	progress: 1,
	stateKind: "seeding",
	stateLabel: "Раздача",
	downloadSpeed: 0,
	etaSeconds: null,
	topicId: "rutracker:100",
	...overrides,
});

const facts = (episodes: number): PackFacts => ({
	releaseTitle: null,
	torrentName: "Show.S01",
	files: Array.from({ length: episodes }, (_, index) => ({
		path: [`Show.S01E0${index + 1}.mkv`],
		included: true,
		done: true,
		playable: true,
		isSample: false,
	})),
});

function setup(
	rows: TitleWatchRecord[],
	opts: {
		schedule?: TitleSchedule | null;
		torrents?: TopicLiveTorrent[];
		pack?: PackFacts | null;
		onFetch?: (rows: Map<string, TitleWatchRecord>) => void;
	} = {},
) {
	const store = new Map(rows.map((row) => [row.id, row]));
	const events: RecordWatchEventInput[] = [];
	const fetched: string[] = [];
	const deps: CompletionDeps = {
		listByState: async (states) =>
			[...store.values()].filter((row) => states.includes(row.watch)),
		loadById: async (id) => store.get(id) ?? null,
		saveWatch: async (row) => {
			store.set(row.id, row);
		},
		fetchSchedule: async (titleId) => {
			fetched.push(titleId);
			opts.onFetch?.(store);
			if (!opts.schedule) throw new Error("TMDB is down");
			return opts.schedule;
		},
		listTopicTorrents: async () => opts.torrents ?? [transfer()],
		loadPack: async () => (opts.pack === undefined ? facts(3) : opts.pack),
		recordEvent: async (event) => {
			events.push(event);
		},
		now: () => NOW,
	};
	return {
		run: () => createCompletion(deps).run(),
		row: () => store.get("w1"),
		events,
		fetched,
	};
}

describe("series", () => {
	test("ended and whole on disk: completed", async () => {
		const world = setup([record()], { schedule: schedule("Ended") });
		expect(await world.run()).toEqual({ completed: 1, reopened: 0 });
		expect(world.row()).toMatchObject({
			watch: "completed",
			completedBy: "auto",
			episodes: { have: 3, total: 3 },
			packDownloadedAt: NOW,
		});
		expect(world.events).toEqual([
			expect.objectContaining({ kind: "completed", message: "3 из 3" }),
		]);
	});

	test("between seasons: the pack is whole but the series goes on", async () => {
		const world = setup([record()], { schedule: schedule("Returning Series") });
		expect(await world.run()).toEqual({ completed: 0, reopened: 0 });
		expect(world.row()).toMatchObject({
			watch: "tracking",
			packDownloadedAt: NOW,
		});
	});

	test("ended but an episode is missing or still downloading", async () => {
		const missing = setup([record()], {
			schedule: schedule("Ended"),
			pack: facts(2),
		});
		await missing.run();
		expect(missing.row()).toMatchObject({
			watch: "tracking",
			episodes: { have: 2, total: 3 },
		});

		const downloading = setup([record()], {
			schedule: schedule("Ended"),
			torrents: [transfer({ progress: 0.9 })],
		});
		await downloading.run();
		expect(downloading.row()?.watch).toBe("tracking");
	});

	test("no TMDB data, or too old: goes on", async () => {
		const none = setup([record()], { schedule: null });
		await none.run();
		expect(none.row()?.watch).toBe("tracking");

		const old = setup(
			[
				record({
					schedule: schedule("Ended", {
						fetchedAt: "2026-12-01T00:00:00.000Z",
					}),
				}),
			],
			{ schedule: null },
		);
		await old.run();
		expect(old.row()?.watch).toBe("tracking");
	});

	test("a series without a TMDB title is never completed", async () => {
		const world = setup([record({ titleId: null })], {
			schedule: schedule("Ended"),
		});
		await world.run();
		expect(world.row()?.watch).toBe("tracking");
		expect(world.fetched).toEqual([]);
	});

	test("downloaded earlier and removed from the engine: completed once it ends", async () => {
		const world = setup([record({ packDownloadedAt: NOW })], {
			schedule: schedule("Ended"),
			torrents: [],
		});
		await world.run();
		expect(world.row()?.watch).toBe("completed");
	});

	test("gone from the engine and never seen whole: goes on", async () => {
		const world = setup([record()], {
			schedule: schedule("Ended"),
			torrents: [],
		});
		await world.run();
		expect(world.row()?.watch).toBe("tracking");
	});

	test("a topic update takes the whole-pack mark away", async () => {
		const world = setup([record({ packDownloadedAt: NOW })], {
			schedule: schedule("Returning Series"),
			torrents: [transfer({ progress: 0.5 })],
		});
		await world.run();
		expect(world.row()?.packDownloadedAt).toBeNull();
	});

	test("brought back by the person: never completed again", async () => {
		const world = setup([record({ keepWatching: true })], {
			schedule: schedule("Ended"),
		});
		await world.run();
		expect(world.row()?.watch).toBe("tracking");
	});

	test("a change made meanwhile wins", async () => {
		const world = setup([record()], {
			schedule: schedule("Ended"),
			onFetch: (rows) => {
				rows.set("w1", record({ watch: "off" }));
			},
		});
		await world.run();
		expect(world.row()?.watch).toBe("off");
		expect(world.events).toEqual([]);
	});
});

describe("films", () => {
	test("downloaded: completed even if it was followed like a series", async () => {
		const world = setup([film({ kind: "tv" })], {
			schedule: schedule("Released"),
		});
		await world.run();
		expect(world.row()).toMatchObject({
			watch: "completed",
			completedBy: "auto",
		});
		expect(world.events[0]?.kind).toBe("downloaded");
	});

	test("still downloading or still waiting: goes on", async () => {
		const downloading = setup([film({ watch: "downloading" })], {
			schedule: schedule("Released"),
			torrents: [transfer({ progress: 0.99 })],
		});
		await downloading.run();
		expect(downloading.row()?.watch).toBe("downloading");

		const waiting = setup([film({ watch: "waiting", topicUrl: null })], {
			schedule: schedule("Released"),
		});
		await waiting.run();
		expect(waiting.row()?.watch).toBe("waiting");
	});
});

describe("rows completed by the old rules", () => {
	const legacy = record({ watch: "completed", completedBy: null });

	test("the series goes on: followed again, nothing lost", async () => {
		const world = setup([legacy], { schedule: schedule("Returning Series") });
		expect(await world.run()).toEqual({ completed: 0, reopened: 1 });
		expect(world.row()).toEqual({
			...legacy,
			watch: "tracking",
			schedule: schedule("Returning Series"),
		});
		expect(world.events[0]?.kind).toBe("reopened");
	});

	test("the series ended: stays completed and is not asked about again", async () => {
		const world = setup([legacy], { schedule: schedule("Ended") });
		await world.run();
		await world.run();
		expect(world.row()).toMatchObject({
			watch: "completed",
			completedBy: "auto",
		});
		expect(world.fetched).toHaveLength(1);
		expect(world.events).toEqual([]);
	});

	test("TMDB is silent: stays as it is until it answers", async () => {
		const world = setup([legacy], { schedule: null });
		await world.run();
		expect(world.row()).toEqual(legacy);
	});

	test("a film stays completed", async () => {
		const world = setup([film({ watch: "completed" })], { schedule: null });
		await world.run();
		expect(world.row()).toMatchObject({
			watch: "completed",
			completedBy: "auto",
		});
	});
});

test("one TMDB failure stops asking for this run", async () => {
	const world = setup(
		[record(), record({ id: "w2", titleId: "tmdb:tv:2", topicUrl: null })],
		{ schedule: null },
	);
	await world.run();
	expect(world.fetched).toHaveLength(1);
});
