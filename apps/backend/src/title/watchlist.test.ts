import { describe, expect, test } from "bun:test";

import { DEFAULT_WATCHLIST_SETTINGS } from "../settings/watchlist-settings";
import type { WantedRelease } from "./release-rules";
import type { Title, TitleKind, TopicLiveTorrent } from "./title.types";
import {
	NO_WATCH_DETAILS,
	type RecordWatchEventInput,
	type TitleWatchRecord,
} from "./watch/check-topic-now";
import type { EngineTorrentSummary } from "./watch/sync-watches-from-engine";
import type { TitleSchedule } from "./watch/title-schedule";
import type { TitleWatchEvent } from "./watch/title-watch-event";
import {
	createWatchlist,
	type WatchlistDeps,
	WatchlistError,
} from "./watchlist";

const NOW = "2026-10-17T10:00:00.000Z";
const TOPIC = "https://rutracker.org/forum/viewtopic.php?t=100";

const watchRecord = (
	overrides: Partial<TitleWatchRecord> = {},
): TitleWatchRecord => ({
	id: "w1",
	topicUrl: null,
	titleId: "tmdb:films:1",
	kind: "films",
	watch: "waiting",
	source: "manual",
	season: null,
	titleName: "Одиссея",
	poster: "https://image.tmdb.org/p.jpg",
	year: 2026,
	size: null,
	registeredAt: null,
	contentHash: null,
	qbHash: null,
	lastCheckedAt: null,
	lastChangedAt: null,
	lastError: null,
	waitingOutcome: null,
	waitingOutcomeDetail: null,
	...NO_WATCH_DETAILS,
	createdAt: "2026-10-01T00:00:00.000Z",
	...overrides,
});

const title = (kind: TitleKind, overrides: Partial<Title["meta"]> = {}) =>
	({
		id: kind === "films" ? "tmdb:films:1" : "tmdb:tv:2",
		facet: kind,
		metaStatus: "ok",
		meta: {
			poster: kind === "films" ? "https://image.tmdb.org/p.jpg" : "tv.jpg",
			backdrop: null,
			name: kind === "films" ? "Одиссея" : "Одни из нас",
			year: kind === "films" ? 2026 : 2023,
			overview: null,
			genres: [],
			cast: [],
			crew: [],
			similar: [],
			runtimeMinutes: null,
			status: null,
			seasons: kind === "tv" ? 2 : null,
			originalName: kind === "films" ? "The Odyssey" : "The Last of Us",
			alternativeNames: [],
			seasonAirYears: {},
			lastAirYear: null,
			...overrides,
		},
		ratings: [],
		watch: null,
	}) satisfies Title;

const tagged = (
	overrides: Partial<TopicLiveTorrent> = {},
): TopicLiveTorrent => ({
	hash: "h1",
	progress: 0.4,
	stateKind: "downloading",
	stateLabel: "Загрузка",
	downloadSpeed: 1000,
	etaSeconds: 60,
	topicId: "rutracker:100",
	...overrides,
});

type Fake = {
	deps: WatchlistDeps;
	rows: Map<string, TitleWatchRecord>;
	checkedWaiting: string[];
	checkedTracking: string[];
	events: RecordWatchEventInput[];
	links: Array<[string, string]>;
};

function makeFake(
	opts: {
		rows?: TitleWatchRecord[];
		titles?: Record<string, Title>;
		torrents?: TopicLiveTorrent[];
		engineTorrents?: EngineTorrentSummary[];
		schedule?: TitleSchedule;
		news?: TitleWatchEvent[];
		checkWaiting?: (rows: Map<string, TitleWatchRecord>, id: string) => void;
	} = {},
): Fake {
	const rows = new Map<string, TitleWatchRecord>();
	for (const row of opts.rows ?? []) rows.set(row.id, { ...row });
	const checkedWaiting: string[] = [];
	const checkedTracking: string[] = [];
	const events: RecordWatchEventInput[] = [];
	const links: Array<[string, string]> = [];
	let nextId = 0;

	const deps: WatchlistDeps = {
		getTitle: async (titleId) => {
			const found = opts.titles?.[titleId];
			if (!found) throw new Error(`no title ${titleId}`);
			return found;
		},
		loadWatchByTitleId: async (titleId) =>
			[...rows.values()].find((r) => r.titleId === titleId) ?? null,
		loadWatchById: async (id) => rows.get(id) ?? null,
		listWatchlistRecords: async () =>
			[...rows.values()].filter((r) => r.titleId !== null),
		saveWatch: async (record) => {
			// Mirrors the real `title_watches_topic_url_unique` constraint.
			if (record.topicUrl !== null) {
				for (const other of rows.values()) {
					if (other.id !== record.id && other.topicUrl === record.topicUrl) {
						throw new Error(
							'duplicate key value violates unique constraint "title_watches_topic_url_unique"',
						);
					}
				}
			}
			rows.set(record.id, { ...record });
		},
		deleteWatch: async (id) => {
			rows.delete(id);
		},
		listTopicTorrents: async () => opts.torrents ?? [],
		listEngineTorrents: async () => opts.engineTorrents ?? [],
		checkWaiting: async (id) => {
			checkedWaiting.push(id);
			opts.checkWaiting?.(rows, id);
			return rows.get(id) ?? null;
		},
		checkTracking: async ({ topicUrl }) => {
			checkedTracking.push(topicUrl);
			return { status: "unchanged", checkedAt: NOW };
		},
		loadRules: async () => DEFAULT_WATCHLIST_SETTINGS,
		loadLastSearchStart: async () => "2026-10-17T09:00:00.000Z",
		fetchSchedule: async () => {
			if (!opts.schedule) throw new Error("TMDB is down");
			return opts.schedule;
		},
		listRecentEvents: async () => opts.news ?? [],
		listHistory: async () => [],
		recordEvent: async (event) => {
			events.push(event);
		},
		linkTopic: async (topicId, titleId) => {
			links.push([topicId, titleId]);
		},
		now: () => NOW,
		newId: () => {
			nextId += 1;
			return `new-${nextId}`;
		},
	};

	return { deps, rows, checkedWaiting, checkedTracking, events, links };
}

describe("watchlist.wait", () => {
	test("creates a waiting film row with name, poster and year", async () => {
		const fake = makeFake({ titles: { "tmdb:films:1": title("films") } });
		const watchlist = createWatchlist(fake.deps);

		const view = await watchlist.wait({ titleId: "tmdb:films:1" });

		expect(fake.rows.get("new-1")).toEqual(
			watchRecord({
				id: "new-1",
				lastChangedAt: NOW,
				createdAt: NOW,
			}),
		);
		expect(view).toMatchObject({
			id: "new-1",
			kind: "films",
			watch: "waiting",
			topicUrl: null,
			season: null,
			progress: null,
		});
	});

	test("stores the latest season for a series", async () => {
		const fake = makeFake({ titles: { "tmdb:tv:2": title("tv") } });
		const watchlist = createWatchlist(fake.deps);

		await watchlist.wait({ titleId: "tmdb:tv:2" });

		expect(fake.rows.get("new-1")).toMatchObject({
			titleId: "tmdb:tv:2",
			kind: "tv",
			watch: "waiting",
			season: 2,
			titleName: "Одни из нас",
			poster: "tv.jpg",
			year: 2023,
		});
	});

	test("an existing tracking watch is returned unchanged and nothing is created", async () => {
		const tracking = watchRecord({
			id: "w-tv",
			titleId: "tmdb:tv:2",
			kind: "tv",
			watch: "tracking",
			topicUrl: TOPIC,
			qbHash: "h1",
		});
		const fake = makeFake({
			rows: [tracking],
			titles: { "tmdb:tv:2": title("tv") },
			engineTorrents: [
				{
					hash: "h1",
					name: "Одни из нас / Сезон: 2 / Серии: 1-5 из 7",
					savePath: "/tv",
					topicId: null,
					size: 1,
				},
			],
		});
		const watchlist = createWatchlist(fake.deps);

		const view = await watchlist.wait({ titleId: "tmdb:tv:2" });

		expect([...fake.rows.values()]).toEqual([tracking]);
		expect(view).toMatchObject({
			id: "w-tv",
			watch: "tracking",
			topicUrl: TOPIC,
			progress: { have: 5, total: 7 },
		});
	});

	test("an off series row with a topic goes back to tracking", async () => {
		const off = watchRecord({
			id: "w-off",
			titleId: "tmdb:tv:2",
			kind: "tv",
			watch: "off",
			topicUrl: TOPIC,
			qbHash: "h1",
			titleName: null,
			poster: null,
			year: null,
		});
		const fake = makeFake({
			rows: [off],
			titles: { "tmdb:tv:2": title("tv") },
		});
		const watchlist = createWatchlist(fake.deps);

		const view = await watchlist.wait({ titleId: "tmdb:tv:2" });

		expect(fake.rows.size).toBe(1);
		expect(fake.rows.get("w-off")).toMatchObject({
			watch: "tracking",
			topicUrl: TOPIC,
			qbHash: "h1",
			titleName: "Одни из нас",
			poster: "tv.jpg",
			year: 2023,
			lastChangedAt: NOW,
		});
		expect(view.watch).toBe("tracking");
	});

	test("an off row without a topic becomes waiting again", async () => {
		const off = watchRecord({
			id: "w-off",
			watch: "off",
			lastError: "boom",
			waitingOutcome: "no-voice",
			lastCheckedAt: "2026-10-10T00:00:00.000Z",
		});
		const fake = makeFake({
			rows: [off],
			titles: { "tmdb:films:1": title("films") },
		});
		const watchlist = createWatchlist(fake.deps);

		await watchlist.wait({ titleId: "tmdb:films:1" });

		expect(fake.rows.size).toBe(1);
		expect(fake.rows.get("w-off")).toMatchObject({
			watch: "waiting",
			topicUrl: null,
			lastError: null,
			waitingOutcome: null,
			lastCheckedAt: null,
			lastChangedAt: NOW,
			createdAt: off.createdAt,
		});
	});

	test("a Title without a TMDB facet cannot be waited for", async () => {
		const fake = makeFake({
			titles: { "tmdb:films:9": { ...title("films"), facet: null } },
		});
		const watchlist = createWatchlist(fake.deps);

		await expect(watchlist.wait({ titleId: "tmdb:films:9" })).rejects.toThrow();
		expect(fake.rows.size).toBe(0);
	});
});

describe("watchlist.wait with degraded TMDB meta", () => {
	const degraded = (): Title => ({
		...title("tv", {
			name: null,
			poster: null,
			year: null,
			seasons: null,
			originalName: null,
		}),
		metaStatus: "degraded",
	});

	test("refuses to create a nameless row", async () => {
		const fake = makeFake({ titles: { "tmdb:tv:2": degraded() } });
		const watchlist = createWatchlist(fake.deps);

		await expect(watchlist.wait({ titleId: "tmdb:tv:2" })).rejects.toThrow(
			WatchlistError,
		);
		expect(fake.rows.size).toBe(0);
	});

	test("leaves an off row untouched", async () => {
		const off = watchRecord({
			id: "w-off",
			titleId: "tmdb:tv:2",
			kind: "tv",
			watch: "off",
			topicUrl: TOPIC,
			qbHash: "h1",
		});
		const fake = makeFake({
			rows: [off],
			titles: { "tmdb:tv:2": degraded() },
		});
		const watchlist = createWatchlist(fake.deps);

		await expect(watchlist.wait({ titleId: "tmdb:tv:2" })).rejects.toThrow(
			WatchlistError,
		);
		expect(fake.rows.get("w-off")).toEqual(off);
	});
});

describe("watchlist.remove", () => {
	test("deletes a waiting row", async () => {
		const fake = makeFake({ rows: [watchRecord()] });
		await createWatchlist(fake.deps).remove({ id: "w1" });
		expect(fake.rows.size).toBe(0);
	});

	test("switches a series row with a topic off", async () => {
		const fake = makeFake({
			rows: [
				watchRecord({
					titleId: "tmdb:tv:2",
					kind: "tv",
					watch: "tracking",
					topicUrl: TOPIC,
				}),
			],
		});
		await createWatchlist(fake.deps).remove({ id: "w1" });
		expect(fake.rows.get("w1")).toMatchObject({
			watch: "off",
			topicUrl: TOPIC,
			lastChangedAt: NOW,
		});
	});

	test("deletes a downloading film row", async () => {
		const fake = makeFake({
			rows: [watchRecord({ watch: "downloading", topicUrl: TOPIC })],
		});
		await createWatchlist(fake.deps).remove({ id: "w1" });
		expect(fake.rows.size).toBe(0);
	});

	test("missing row is a no-op", async () => {
		const fake = makeFake();
		await createWatchlist(fake.deps).remove({ id: "nope" });
		expect(fake.rows.size).toBe(0);
	});
});

describe("watchlist.list", () => {
	test("attaches the transfer from the topic tag and excludes off rows", async () => {
		const fake = makeFake({
			rows: [
				watchRecord({ id: "w1", watch: "downloading", topicUrl: TOPIC }),
				watchRecord({ id: "w2", titleId: "tmdb:films:2", watch: "off" }),
				watchRecord({ id: "w3", titleId: "tmdb:films:3" }),
			],
			torrents: [tagged()],
		});

		const items = await createWatchlist(fake.deps).list();

		expect(items.map((item) => item.id)).toEqual(["w1", "w3"]);
		expect(items[0]).toEqual({
			id: "w1",
			titleId: "tmdb:films:1",
			kind: "films",
			name: "Одиссея",
			poster: "https://image.tmdb.org/p.jpg",
			year: 2026,
			season: null,
			watch: "downloading",
			topicUrl: TOPIC,
			lastCheckedAt: null,
			lastChangedAt: null,
			lastError: null,
			waitingOutcome: null,
			waitingOutcomeDetail: null,
			wanted: null,
			releaseTitle: null,
			findings: null,
			schedule: null,
			isPackDownloaded: false,
			nextSeason: null,
			nextCheckAt: null,
			completedBy: null,
			keepWatching: false,
			episodes: null,
			transfer: {
				hash: "h1",
				progress: 0.4,
				stateKind: "downloading",
				stateLabel: "Загрузка",
				downloadSpeed: 1000,
				etaSeconds: 60,
			},
			createdAt: "2026-10-01T00:00:00.000Z",
		});
		expect(items[1]?.transfer).toBeNull();
	});

	test("episodes come from the qB torrent name of a tracked series", async () => {
		const fake = makeFake({
			rows: [
				watchRecord({
					titleId: "tmdb:tv:2",
					kind: "tv",
					watch: "tracking",
					topicUrl: TOPIC,
				}),
			],
			torrents: [tagged()],
			engineTorrents: [
				{
					hash: "h1",
					name: "Одни из нас / Сезон: 2 / Серии: 1-5 из 7",
					savePath: "/tv",
					topicId: "rutracker:100",
					size: 1,
				},
			],
		});

		const [item] = await createWatchlist(fake.deps).list();

		expect(item?.episodes).toEqual({ have: 5, total: 7 });
	});

	test("qBittorrent being down still lists the rows", async () => {
		const fake = makeFake({ rows: [watchRecord()] });
		fake.deps.listTopicTorrents = async () => {
			throw new Error("qB down");
		};
		fake.deps.listEngineTorrents = async () => {
			throw new Error("qB down");
		};

		const items = await createWatchlist(fake.deps).list();

		expect(items).toHaveLength(1);
		expect(items[0]?.transfer).toBeNull();
	});
});

describe("watchlist.list backfills legacy rows", () => {
	const legacy = (id: string, titleId = "tmdb:tv:2") =>
		watchRecord({
			id,
			titleId,
			kind: "tv",
			watch: "tracking",
			topicUrl: `https://rutracker.org/forum/viewtopic.php?t=${id}`,
			titleName: null,
			poster: null,
			year: null,
		});

	test("fills name, poster and year from TMDB and lists them", async () => {
		const fake = makeFake({
			rows: [legacy("1")],
			titles: { "tmdb:tv:2": title("tv") },
		});

		const [item] = await createWatchlist(fake.deps).list();

		expect(item).toMatchObject({
			name: "Одни из нас",
			poster: "tv.jpg",
			year: 2023,
		});
		expect(fake.rows.get("1")).toMatchObject({
			titleName: "Одни из нас",
			poster: "tv.jpg",
			year: 2023,
			watch: "tracking",
		});
	});

	test("at most 5 rows per call; non-TMDB titles are skipped", async () => {
		const rows = [
			...["1", "2", "3", "4", "5", "6", "7"].map((id) => legacy(id)),
			legacy("8", "topic:8"),
		];
		const fake = makeFake({ rows, titles: { "tmdb:tv:2": title("tv") } });
		const asked: string[] = [];
		const getTitle = fake.deps.getTitle;
		fake.deps.getTitle = async (titleId) => {
			asked.push(titleId);
			return getTitle(titleId);
		};

		const items = await createWatchlist(fake.deps).list();

		expect(asked).toHaveLength(5);
		expect(asked.every((id) => id === "tmdb:tv:2")).toBe(true);
		expect(items.filter((item) => item.name !== null)).toHaveLength(5);
		expect(items).toHaveLength(8);
	});

	test("TMDB errors or degraded meta never fail the list", async () => {
		const fake = makeFake({
			rows: [legacy("1"), legacy("2", "tmdb:tv:3")],
			titles: {
				"tmdb:tv:3": { ...title("tv"), metaStatus: "degraded" },
			},
		});

		const items = await createWatchlist(fake.deps).list();

		expect(items).toHaveLength(2);
		expect(items.every((item) => item.name === null)).toBe(true);
		expect(fake.rows.get("2")?.titleName).toBeNull();
	});

	test("a row filled while TMDB was asked is listed with that name and not saved again", async () => {
		const fake = makeFake({
			rows: [legacy("1")],
			titles: { "tmdb:tv:2": title("tv") },
		});
		const getTitle = fake.deps.getTitle;
		fake.deps.getTitle = async (titleId) => {
			const row = fake.rows.get("1");
			if (row) fake.rows.set("1", { ...row, titleName: "Уже есть" });
			return getTitle(titleId);
		};
		let saves = 0;
		const save = fake.deps.saveWatch;
		fake.deps.saveWatch = async (record) => {
			saves += 1;
			await save(record);
		};

		const [item] = await createWatchlist(fake.deps).list();

		expect(item?.name).toBe("Уже есть");
		expect(saves).toBe(0);
	});

	test("a save failure never fails the list", async () => {
		const fake = makeFake({
			rows: [legacy("1")],
			titles: { "tmdb:tv:2": title("tv") },
		});
		fake.deps.saveWatch = async () => {
			throw new Error("db down");
		};

		const items = await createWatchlist(fake.deps).list();

		expect(items).toHaveLength(1);
	});
});

describe("watchlist.checkNow", () => {
	test("a waiting row goes through the waiting search", async () => {
		const fake = makeFake({
			rows: [watchRecord()],
			checkWaiting: (rows, id) => {
				const row = rows.get(id);
				if (row) rows.set(id, { ...row, waitingOutcome: "no-releases" });
			},
		});

		const item = await createWatchlist(fake.deps).checkNow({ id: "w1" });

		expect(fake.checkedWaiting).toEqual(["w1"]);
		expect(fake.checkedTracking).toEqual([]);
		expect(item?.waitingOutcome).toBe("no-releases");
	});

	test("a tracking row goes through the existing title check", async () => {
		const fake = makeFake({
			rows: [
				watchRecord({
					titleId: "tmdb:tv:2",
					kind: "tv",
					watch: "tracking",
					topicUrl: TOPIC,
				}),
			],
		});

		const item = await createWatchlist(fake.deps).checkNow({ id: "w1" });

		expect(fake.checkedTracking).toEqual([TOPIC]);
		expect(fake.checkedWaiting).toEqual([]);
		expect(item?.id).toBe("w1");
	});

	test("a waiting row merged into another watch returns that watch", async () => {
		const owner = watchRecord({
			id: "owner",
			titleId: null,
			watch: "downloading",
			topicUrl: TOPIC,
		});
		const fake = makeFake({
			rows: [watchRecord(), owner],
			checkWaiting: (rows, id) => {
				rows.set("owner", { ...owner, titleId: "tmdb:films:1" });
				rows.delete(id);
			},
		});

		const item = await createWatchlist(fake.deps).checkNow({ id: "w1" });

		expect(item?.id).toBe("owner");
	});

	test("missing row returns null", async () => {
		const fake = makeFake();
		expect(
			await createWatchlist(fake.deps).checkNow({ id: "nope" }),
		).toBeNull();
	});
});

const SEASON_1_TOPIC = "https://rutracker.org/forum/viewtopic.php?t=51";
const SEASON_2_TOPIC = "https://rutracker.org/forum/viewtopic.php?t=52";

/** Old-model data: one row per season topic for the same Title. */
const multiRowSeries = () => [
	// Newest first, so `loadWatchByTitleId` returns season 2.
	watchRecord({
		id: "s2",
		titleId: "tmdb:tv:2",
		kind: "tv",
		watch: "tracking",
		season: 2,
		topicUrl: SEASON_2_TOPIC,
	}),
	watchRecord({
		id: "s1",
		titleId: "tmdb:tv:2",
		kind: "tv",
		watch: "tracking",
		season: 1,
		topicUrl: SEASON_1_TOPIC,
	}),
];

describe("watchlist.checkNow on a multi-row series", () => {
	test("checks the clicked row's own topic", async () => {
		const fake = makeFake({ rows: multiRowSeries() });

		const item = await createWatchlist(fake.deps).checkNow({ id: "s1" });

		expect(fake.checkedTracking).toEqual([SEASON_1_TOPIC]);
		expect(item?.id).toBe("s1");
	});

	test("a paused row is checked by its own topic too", async () => {
		const rows = multiRowSeries();
		rows[1] = { ...(rows[1] as TitleWatchRecord), watch: "paused" };
		const fake = makeFake({ rows });

		await createWatchlist(fake.deps).checkNow({ id: "s1" });

		expect(fake.checkedTracking).toEqual([SEASON_1_TOPIC]);
	});
});

describe("watchlist.setState", () => {
	test("pauses the clicked row only", async () => {
		const fake = makeFake({ rows: multiRowSeries() });

		const item = await createWatchlist(fake.deps).setState({
			id: "s1",
			watch: "paused",
		});

		expect(item).toMatchObject({ id: "s1", watch: "paused" });
		expect(fake.rows.get("s1")).toMatchObject({
			watch: "paused",
			topicUrl: SEASON_1_TOPIC,
		});
		expect(fake.rows.get("s2")).toMatchObject({
			watch: "tracking",
			topicUrl: SEASON_2_TOPIC,
		});
	});

	test("resumes a paused row", async () => {
		const rows = multiRowSeries();
		rows[1] = { ...(rows[1] as TitleWatchRecord), watch: "paused" };
		const fake = makeFake({ rows });

		await createWatchlist(fake.deps).setState({ id: "s1", watch: "tracking" });

		expect(fake.rows.get("s1")?.watch).toBe("tracking");
	});

	test("only a tracking or paused row with a topic can change state", async () => {
		const fake = makeFake({ rows: [watchRecord()] });

		await expect(
			createWatchlist(fake.deps).setState({ id: "w1", watch: "paused" }),
		).rejects.toBeInstanceOf(WatchlistError);
		expect(fake.rows.get("w1")?.watch).toBe("waiting");
	});

	test("missing row returns null", async () => {
		const fake = makeFake();
		expect(
			await createWatchlist(fake.deps).setState({
				id: "nope",
				watch: "paused",
			}),
		).toBeNull();
	});
});

const SCHEDULE: TitleSchedule = {
	fetchedAt: NOW,
	status: "Returning Series",
	releaseDate: null,
	digitalDate: null,
	nextEpisode: {
		season: 3,
		episode: 1,
		airDate: "2027-01-10",
		name: null,
	},
	lastEpisode: null,
	seasons: [
		{ number: 1, episodes: 9, airDate: "2023-01-15" },
		{ number: 2, episodes: 7, airDate: "2025-04-13" },
	],
};

const WANTED: WantedRelease = {
	minResolution: "4K",
	maxResolution: null,
	hdr: "hdr",
	voice: null,
	minSizeGb: null,
	maxSizeGb: null,
	includeWords: [],
	excludeWords: [],
	trackers: [],
};

const NO_RULES: WantedRelease = {
	...WANTED,
	minResolution: null,
	hdr: null,
};

const tvRecord = (overrides: Partial<TitleWatchRecord> = {}) =>
	watchRecord({
		titleId: "tmdb:tv:2",
		kind: "tv",
		season: 2,
		watch: "tracking",
		topicUrl: TOPIC,
		schedule: SCHEDULE,
		...overrides,
	});

describe("waiting for a particular release", () => {
	test("a new film watch keeps the rules and the calendar", async () => {
		const fake = makeFake({
			titles: { "tmdb:films:1": title("films") },
			schedule: SCHEDULE,
		});
		await createWatchlist(fake.deps).wait({
			titleId: "tmdb:films:1",
			wanted: WANTED,
		});
		expect(fake.rows.get("new-1")).toMatchObject({
			watch: "waiting",
			wanted: WANTED,
			schedule: SCHEDULE,
		});
		expect(fake.events.map((event) => event.kind)).toEqual(["waiting-started"]);
	});

	test("TMDB's calendar being down does not stop the wait", async () => {
		const fake = makeFake({ titles: { "tmdb:films:1": title("films") } });
		await createWatchlist(fake.deps).wait({ titleId: "tmdb:films:1" });
		expect(fake.rows.get("new-1")).toMatchObject({
			watch: "waiting",
			wanted: null,
			schedule: null,
		});
	});

	test.each(["downloading", "completed"] as const)(
		"a %s film waits again for the described release, not for the one it has",
		async (state) => {
			const fake = makeFake({
				rows: [
					watchRecord({
						watch: state,
						topicUrl: TOPIC,
						completedBy: state === "completed" ? "auto" : null,
						releaseTitle: "1080p",
					}),
				],
			});
			const view = await createWatchlist(fake.deps).wait({
				titleId: "tmdb:films:1",
				wanted: WANTED,
			});
			expect(view.id).toBe("w1");
			expect(fake.rows.get("w1")).toMatchObject({
				watch: "waiting",
				topicUrl: null,
				wanted: WANTED,
				ignoredTopics: [TOPIC],
				completedBy: null,
				releaseTitle: null,
			});
			// The files already here stay linked to the Title.
			expect(fake.links).toEqual([["rutracker:100", "tmdb:films:1"]]);
		},
	);

	test("rules that say nothing leave a downloaded film alone", async () => {
		const row = watchRecord({ watch: "completed", topicUrl: TOPIC });
		const fake = makeFake({ rows: [row] });
		await createWatchlist(fake.deps).wait({
			titleId: "tmdb:films:1",
			wanted: NO_RULES,
		});
		expect(fake.rows.get("w1")).toEqual(row);
	});

	test("changing the rules forgets the answer about the old ones", async () => {
		const fake = makeFake({
			rows: [
				watchRecord({
					waitingOutcome: "no-hdr",
					findings: { checkedAt: NOW, matched: 1, unrelated: 0, rejected: [] },
				}),
			],
		});
		const watchlist = createWatchlist(fake.deps);
		const item = await watchlist.setWanted({ id: "w1", wanted: WANTED });
		expect(item).toMatchObject({
			wanted: WANTED,
			waitingOutcome: null,
			findings: null,
		});
		await watchlist.setWanted({ id: "w1", wanted: NO_RULES });
		expect(fake.rows.get("w1")?.wanted).toBeNull();
	});

	test("rules can't change once a release is found", async () => {
		const fake = makeFake({
			rows: [watchRecord({ watch: "downloading", topicUrl: TOPIC })],
		});
		await expect(
			createWatchlist(fake.deps).setWanted({ id: "w1", wanted: WANTED }),
		).rejects.toThrow(WatchlistError);
	});
});

describe("completed watches", () => {
	test("a restored series is followed again and stays so", async () => {
		const fake = makeFake({
			rows: [
				tvRecord({
					watch: "completed",
					completedBy: "auto",
					packDownloadedAt: NOW,
				}),
			],
		});
		const item = await createWatchlist(fake.deps).restore({ id: "w1" });
		expect(item).toMatchObject({
			watch: "tracking",
			keepWatching: true,
			topicUrl: TOPIC,
			completedBy: null,
		});
	});

	test("a film comes back only with a release to wait for", async () => {
		const fake = makeFake({
			rows: [
				watchRecord({
					watch: "completed",
					completedBy: "auto",
					topicUrl: TOPIC,
				}),
			],
		});
		const watchlist = createWatchlist(fake.deps);
		await expect(watchlist.restore({ id: "w1" })).rejects.toThrow(
			WatchlistError,
		);
		await expect(
			watchlist.restore({ id: "w1", wanted: NO_RULES }),
		).rejects.toThrow(WatchlistError);
		expect(fake.rows.get("w1")?.watch).toBe("completed");

		await watchlist.restore({ id: "w1", wanted: WANTED });
		expect(fake.rows.get("w1")).toMatchObject({
			watch: "waiting",
			ignoredTopics: [TOPIC],
			wanted: WANTED,
		});
	});

	test("only a completed watch can be restored", async () => {
		const fake = makeFake({ rows: [tvRecord()] });
		await expect(
			createWatchlist(fake.deps).restore({ id: "w1" }),
		).rejects.toThrow(WatchlistError);
	});

	test("finished by hand, but not while still waiting", async () => {
		const fake = makeFake({
			rows: [tvRecord({ keepWatching: true }), watchRecord({ id: "w2" })],
		});
		const watchlist = createWatchlist(fake.deps);
		expect(await watchlist.finish({ id: "w1" })).toMatchObject({
			watch: "completed",
			completedBy: "user",
			keepWatching: false,
		});
		await expect(watchlist.finish({ id: "w2" })).rejects.toThrow(
			WatchlistError,
		);
	});
});

describe("watchlist.waitNextSeason", () => {
	test("waits for the season TMDB lists, once this one is on disk", async () => {
		const fake = makeFake({
			rows: [tvRecord({ packDownloadedAt: NOW, wanted: WANTED })],
		});
		const watchlist = createWatchlist(fake.deps);
		expect((await watchlist.list())[0]?.nextSeason).toBe(3);
		await watchlist.waitNextSeason({ id: "w1" });
		expect(fake.rows.get("w1")).toMatchObject({
			watch: "waiting",
			season: 3,
			topicUrl: null,
			ignoredTopics: [TOPIC],
			packDownloadedAt: null,
			wanted: WANTED,
		});
		expect(fake.events.at(-1)).toMatchObject({
			kind: "next-season",
			message: "3",
		});
	});

	test("refuses while episodes of this season are missing", async () => {
		const row = tvRecord();
		const fake = makeFake({ rows: [row] });
		await expect(
			createWatchlist(fake.deps).waitNextSeason({ id: "w1" }),
		).rejects.toThrow(WatchlistError);
		expect(fake.rows.get("w1")).toEqual(row);
	});
});

describe("watchlist.waitSeason", () => {
	const TV = "tmdb:tv:2";
	const tvRecord = (overrides: Partial<TitleWatchRecord> = {}) =>
		watchRecord({ titleId: TV, kind: "tv", ...overrides });

	test("a series nobody follows starts waiting for that season", async () => {
		const fake = makeFake({ titles: { [TV]: title("tv") } });
		await createWatchlist(fake.deps).waitSeason({ titleId: TV, season: 2 });
		expect([...fake.rows.values()]).toMatchObject([
			{ titleId: TV, watch: "waiting", season: 2 },
		]);
	});

	test("a finished watch goes on with the next season", async () => {
		const fake = makeFake({
			rows: [tvRecord({ watch: "completed", season: 1, topicUrl: TOPIC })],
		});
		await createWatchlist(fake.deps).waitSeason({ titleId: TV, season: 2 });
		expect([...fake.rows.values()]).toMatchObject([
			{ id: "w1", watch: "waiting", season: 2, topicUrl: null },
		]);
	});

	test("leaves alone a search under way and a series followed that far", async () => {
		for (const row of [
			tvRecord({ watch: "waiting", season: 1 }),
			tvRecord({ watch: "downloading", season: 1 }),
			tvRecord({ watch: "tracking", season: 2 }),
			tvRecord({ watch: "paused", season: null }),
		]) {
			const fake = makeFake({ rows: [row] });
			const watchlist = createWatchlist(fake.deps);
			expect(await watchlist.waitSeason({ titleId: TV, season: 2 })).toBeNull();
			expect(fake.rows.get("w1")).toEqual(row);
		}
	});
});

describe("watchlist.overview", () => {
	test("tells when each kind of watch is checked next and names the news", async () => {
		const event = (id: string, titleId: string | null): TitleWatchEvent => ({
			id,
			titleId,
			topicUrl: null,
			kind: "download-started",
			message: null,
			previousSize: null,
			newSize: null,
			createdAt: NOW,
		});
		const fake = makeFake({
			rows: [
				watchRecord(),
				tvRecord({ id: "w2" }),
				tvRecord({
					id: "w3",
					titleId: "tmdb:tv:3",
					topicUrl: null,
					watch: "paused",
				}),
			],
			news: [
				event("e1", "tmdb:films:1"),
				event("e2", "tmdb:films:404"),
				event("e3", null),
			],
		});
		const overview = await createWatchlist(fake.deps).overview();
		// Last run at 09:00, every 24 h.
		expect(overview.nextWaitingCheckAt).toBe("2026-10-18T09:00:00.000Z");
		expect(overview.items.map((item) => item.nextCheckAt)).toEqual([
			overview.nextWaitingCheckAt,
			overview.nextNightlyCheckAt,
			null,
		]);
		expect(overview.news.map(({ id, name }) => [id, name])).toEqual([
			["e1", "Одиссея"],
		]);
	});
});
