/**
 * Runs the real SQL in a throwaway database next to the configured one.
 * Skipped when Postgres is not reachable.
 */
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import path from "node:path";

import { SQL } from "bun";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";

import { engineTorrentStats } from "../db/engine/engine-torrent-stats.schema";
import { relations } from "../db/relations";
import { titleLinks } from "../db/title/title-link.schema";
import {
	type TitleWatchEventKind,
	titleWatchEvents,
} from "../db/title/title-watch-event.schema";
import { titleWatches } from "../db/title/title-watch.schema";
import { torrents } from "../db/torrent/torrent.schema";
import { transferDailySpeedStats } from "../db/transfer/transfer-daily-speed-stats.schema";
import { transferHourlyStats } from "../db/transfer/transfer-hourly-stats.schema";
import { transferSnapshots } from "../db/transfer/transfer-snapshot.schema";
import { workerRuns } from "../db/workers/worker-run.schema";
import { env } from "../utils/env";
import { createActivityLog, type TorrentSample } from "./activity-log";
import { createStatsRepository } from "./stats.repository";

const database = `brotracker_stats_test_${process.pid}`;

async function openAdmin(): Promise<SQL | null> {
	const client = new SQL(env.DATABASE_URL, { max: 1, connectionTimeout: 2 });
	try {
		await client.unsafe(`CREATE DATABASE ${database}`);
		return client;
	} catch {
		await client.close();
		return null;
	}
}

const admin = await openAdmin();
const testUrl = new URL(env.DATABASE_URL);
testUrl.pathname = `/${database}`;
const client = new SQL(testUrl.href, { max: 4 });
const db = drizzle({ client, relations });

const repo = createStatsRepository(db);
const log = createActivityLog(db);

const MOSCOW = "Europe/Moscow";
const NOW = new Date("2026-12-23T10:20:00Z");
const PRESETS = [
	{ id: "films", kind: "films" as const },
	{ id: "series", kind: "tv" as const },
];

function hourRow(
	hour: string,
	values: Partial<typeof transferHourlyStats.$inferInsert> = {},
): typeof transferHourlyStats.$inferInsert {
	return {
		hour: new Date(hour),
		samples: 1,
		sumDownloadSpeed: 0,
		activeDownloadSamples: 0,
		sumUploadSpeed: 0,
		activeUploadSamples: 0,
		...values,
	};
}

function torrent(
	infoHash: string,
	values: Partial<TorrentSample> = {},
): TorrentSample {
	return {
		infoHash,
		name: infoHash,
		sizeBytes: 100,
		sessionUploadedBytes: 0,
		topicId: null,
		folderPresetId: null,
		addedAt: null,
		...values,
	};
}

function cached(
	torrentId: string,
	values: Partial<typeof torrents.$inferInsert> = {},
): typeof torrents.$inferInsert {
	return {
		torrentId,
		title: torrentId,
		titleNorm: torrentId,
		category: "",
		forumId: "1",
		authorId: "1",
		size: 1000,
		seeds: 50,
		leeches: 0,
		downloads: 0,
		registeredAt: NOW,
		torrentFileUrl: "",
		topicUrl: "",
		...values,
	};
}

describe.skipIf(!admin)("stats SQL", () => {
	beforeAll(async () => {
		await migrate(db, {
			migrationsFolder: path.join(import.meta.dir, "../../drizzle"),
		});
	});

	afterAll(async () => {
		await client.close();
		await admin?.unsafe(`DROP DATABASE ${database} WITH (FORCE)`);
		await admin?.close();
	});

	beforeEach(async () => {
		await db.execute(sql`
			TRUNCATE ${transferHourlyStats}, ${transferSnapshots}, ${transferDailySpeedStats},
				${engineTorrentStats}, ${torrents}, ${titleLinks}, ${titleWatches},
				${titleWatchEvents}, ${workerRuns}
		`);
	});

	describe("countersAt", () => {
		async function downloadedAt(moments: string[], timezone = MOSCOW) {
			const readings = await repo.countersAt({ moments, timezone, now: NOW });
			return readings.map((reading) => reading?.downloadedBytes ?? null);
		}

		test("reads local midnights from the hourly log", async () => {
			await db.insert(transferHourlyStats).values([
				// Ends at 21:00 UTC = midnight in Moscow.
				hourRow("2026-12-21T20:00:00Z", {
					downloadedBytes: 100,
					uploadedBytes: 0,
				}),
				hourRow("2026-12-21T21:00:00Z", {
					downloadedBytes: 180,
					uploadedBytes: 0,
				}),
				hourRow("2026-12-21T23:00:00Z", {
					downloadedBytes: 200,
					uploadedBytes: 0,
				}),
			]);
			expect(await downloadedAt(["2026-12-22"])).toEqual([100]);
			expect(await downloadedAt(["2026-12-22"], "UTC")).toEqual([200]);
		});

		test("falls back to UTC-day counters, and keeps gaps unknown", async () => {
			await db.insert(transferSnapshots).values([
				{ day: "2026-12-10", downloadedBytes: 10, uploadedBytes: 1 },
				{ day: "2026-12-11", downloadedBytes: 30, uploadedBytes: 2 },
				{ day: "2026-12-15", downloadedBytes: 90, uploadedBytes: 3 },
			]);
			expect(
				await downloadedAt([
					"2026-12-10",
					"2026-12-11",
					"2026-12-12",
					"2026-12-13",
					"2026-12-14",
					"2026-12-15",
					"2026-12-16",
				]),
			).toEqual([null, 10, 30, null, null, null, 90]);
			// West of UTC the same days line up too.
			expect(await downloadedAt(["2026-12-12"], "America/New_York")).toEqual([
				30,
			]);
		});

		test("now and the future take the newest reading", async () => {
			await db.insert(transferSnapshots).values([
				{ day: "2026-12-22", downloadedBytes: 10, uploadedBytes: 1 },
				{ day: "2026-12-23", downloadedBytes: 70, uploadedBytes: 2 },
			]);
			await db.insert(transferHourlyStats).values([
				hourRow("2026-12-23T09:00:00Z", {
					downloadedBytes: 60,
					uploadedBytes: 2,
				}),
				hourRow("2026-12-23T10:00:00Z", {
					downloadedBytes: 70,
					uploadedBytes: 2,
				}),
			]);
			expect(await downloadedAt(["2026-12-24"])).toEqual([70]);
		});

		test("ignores backfilled hours, which have no counters", async () => {
			await db
				.insert(transferHourlyStats)
				.values([hourRow("2026-12-21T20:00:00Z")]);
			expect(await downloadedAt(["2026-12-22"])).toEqual([null]);
		});
	});

	test("recordingStart reports local days", async () => {
		expect(await repo.recordingStart(MOSCOW)).toEqual({
			firstDay: null,
			firstHourlyDay: null,
			firstHour: null,
		});
		await db
			.insert(transferSnapshots)
			.values([{ day: "2026-12-10", downloadedBytes: 1, uploadedBytes: 1 }]);
		await db
			.insert(transferHourlyStats)
			.values([hourRow("2026-12-11T22:00:00Z")]);
		expect(await repo.recordingStart(MOSCOW)).toEqual({
			firstDay: "2026-12-10",
			firstHourlyDay: "2026-12-12",
			firstHour: "2026-12-11T22:00:00Z",
		});
	});

	test("speeds join the hourly log with older UTC days", async () => {
		await db.insert(transferDailySpeedStats).values([
			{
				day: "2026-12-14",
				minDownloadSpeed: 5,
				maxDownloadSpeed: 15,
				sumDownloadSpeed: 20,
				activeDownloadSamples: 2,
			},
			// Covered by the hourly log: must not count twice.
			{
				day: "2026-12-16",
				minDownloadSpeed: 1,
				maxDownloadSpeed: 999,
				sumDownloadSpeed: 1000,
				activeDownloadSamples: 2,
			},
		]);
		await db.insert(transferHourlyStats).values([
			hourRow("2026-12-15T21:00:00Z", {
				minDownloadSpeed: 40,
				maxDownloadSpeed: 60,
				sumDownloadSpeed: 100,
				activeDownloadSamples: 2,
			}),
			hourRow("2026-12-16T09:00:00Z"),
		]);
		const range = { from: "2026-12-13", to: "2026-12-16", timezone: MOSCOW };
		const daily = await repo.speeds({ ...range, granularity: "day" });
		expect([...daily.keys()].sort()).toEqual(["2026-12-14", "2026-12-16"]);
		expect(daily.get("2026-12-16")?.download).toEqual({
			min: 40,
			max: 60,
			sum: 100,
			samples: 2,
		});
		expect(daily.get("2026-12-16")?.upload).toEqual({
			min: null,
			max: null,
			sum: 0,
			samples: 0,
		});

		const weekly = await repo.speeds({ ...range, granularity: "week" });
		// The 13th is a Sunday; the rest belongs to the week of the 14th.
		expect(weekly.get("2026-12-14")?.download).toEqual({
			min: 5,
			max: 60,
			sum: 120,
			samples: 4,
		});
	});

	test("hours use the local weekday and hour", async () => {
		await db.insert(transferHourlyStats).values([
			// Monday 23:00 UTC = Tuesday 02:00 in Moscow.
			hourRow("2026-12-21T23:00:00Z", { samples: 4, sumUploadSpeed: 80 }),
			hourRow("2026-12-14T23:00:00Z", { samples: 1, sumUploadSpeed: 20 }),
			hourRow("2026-11-01T23:00:00Z", { samples: 9, sumUploadSpeed: 900 }),
		]);
		expect(
			await repo.hours({
				from: "2026-12-01",
				to: "2026-12-23",
				timezone: MOSCOW,
			}),
		).toEqual([
			{
				weekday: 2,
				hour: 2,
				samples: 5,
				sumDownloadSpeed: 0,
				sumUploadSpeed: 100,
			},
		]);
	});

	describe("activity log", () => {
		const idle = {
			downloadedBytes: 10,
			uploadedBytes: 20,
			downloadSpeed: 0,
			uploadSpeed: 0,
			freeSpaceBytes: 500,
		};

		test("folds samples into their hour", async () => {
			await log.recordActivity(
				{ ...idle, downloadSpeed: 100 },
				new Date("2026-12-23T10:05:00Z"),
			);
			await log.recordActivity(idle, new Date("2026-12-23T10:20:00Z"));
			await log.recordActivity(
				{
					...idle,
					downloadedBytes: 40,
					downloadSpeed: 50,
					freeSpaceBytes: null,
				},
				new Date("2026-12-23T10:59:59Z"),
			);
			await log.recordActivity(idle, new Date("2026-12-23T11:00:00Z"));

			const rows = await db
				.select()
				.from(transferHourlyStats)
				.orderBy(transferHourlyStats.hour);
			expect(rows).toHaveLength(2);
			expect(rows[0]).toEqual({
				hour: new Date("2026-12-23T10:00:00Z"),
				downloadedBytes: 40,
				uploadedBytes: 20,
				freeSpaceBytes: 500,
				samples: 3,
				minDownloadSpeed: 50,
				maxDownloadSpeed: 100,
				sumDownloadSpeed: 150,
				activeDownloadSamples: 2,
				minUploadSpeed: null,
				maxUploadSpeed: null,
				sumUploadSpeed: 0,
				activeUploadSamples: 0,
			});
		});

		test("adds up a torrent's uploads across engine restarts", async () => {
			for (const uploaded of [100, 250, 250, 30, 40]) {
				await log.recordTorrents(
					[torrent("AA", { sessionUploadedBytes: uploaded })],
					NOW,
				);
			}
			const [row] = await db.select().from(engineTorrentStats);
			// 250 before the restart, 40 after it.
			expect(row).toMatchObject({ infoHash: "aa", uploadedBytes: 290 });
		});

		test("keeps removed torrents and takes them back", async () => {
			await log.recordTorrents([torrent("aa"), torrent("bb")], NOW);
			await log.recordTorrents([torrent("bb")], NOW);
			const removed = await db
				.select()
				.from(engineTorrentStats)
				.orderBy(engineTorrentStats.infoHash);
			expect(removed.map((row) => row.removedAt)).toEqual([NOW, null]);

			await log.recordTorrents([torrent("aa"), torrent("bb")], NOW);
			const back = await db.select().from(engineTorrentStats);
			expect(back.every((row) => row.removedAt === null)).toBe(true);

			await log.recordTorrents([], NOW);
			const none = await db.select().from(engineTorrentStats);
			expect(none.every((row) => row.removedAt !== null)).toBe(true);
		});

		test("a torrent still being checked keeps its known size", async () => {
			await log.recordTorrents([torrent("aa", { sizeBytes: 700 })], NOW);
			await log.recordTorrents([torrent("aa", { sizeBytes: 0 })], NOW);
			const [row] = await db.select().from(engineTorrentStats);
			expect(row?.sizeBytes).toBe(700);
		});
	});

	describe("library", () => {
		test("is empty without torrents", async () => {
			expect(await repo.library(PRESETS)).toMatchObject({
				count: 0,
				sizeBytes: 0,
				byKind: [],
				largest: [],
				uploadsSince: null,
				rare: { count: 0, rarest: null },
				catalog: { count: 0, sizeBytes: 0 },
			});
			expect(await repo.averageFilmBytes(PRESETS)).toBeNull();
		});

		test("breaks torrents down by kind, quality and tracker", async () => {
			await db
				.insert(torrents)
				.values([
					cached("rutracker:1", { resolution: "4K", hdr: "HDR", seeds: 2 }),
					cached("kinozal:2", { resolution: "1080p", hdr: "SDR", seeds: 0 }),
					cached("rutor:9", { size: 5 }),
				]);
			await db.insert(titleLinks).values([
				{ key: "topic:kinozal:2", titleId: "tmdb:tv:7" },
				{ key: "qb:cc", titleId: "tmdb:films:8" },
			]);
			await log.recordTorrents(
				[
					torrent("aa", {
						topicId: "rutracker:1",
						folderPresetId: "films",
						sizeBytes: 400,
						sessionUploadedBytes: 10,
					}),
					torrent("bb", { topicId: "kinozal:2", sizeBytes: 300 }),
					torrent("cc", { name: "Film.720p.mkv", sizeBytes: 200 }),
					torrent("dd", { sizeBytes: 50, sessionUploadedBytes: 90 }),
				],
				NOW,
			);
			await log.recordTorrents(
				[
					torrent("aa", {
						sizeBytes: 400,
						sessionUploadedBytes: 10,
					}),
					torrent("bb", { sizeBytes: 300 }),
					torrent("cc", { name: "Film.720p.mkv", sizeBytes: 200 }),
				],
				NOW,
			);

			const library = await repo.library(PRESETS);
			expect(library).toMatchObject({ count: 3, sizeBytes: 900 });
			expect(library.byKind).toEqual([
				{ key: "films", count: 2, sizeBytes: 600 },
				{ key: "tv", count: 1, sizeBytes: 300 },
			]);
			expect(library.byResolution).toEqual([
				{ key: "4K", count: 1, sizeBytes: 400 },
				{ key: "1080p", count: 1, sizeBytes: 300 },
				{ key: "720p", count: 1, sizeBytes: 200 },
			]);
			expect(library.byHdr.map((slice) => slice.key)).toEqual([
				"HDR",
				"SDR",
				"unknown",
			]);
			expect(library.byTracker.map((slice) => slice.key)).toEqual([
				"rutracker",
				"kinozal",
				"none",
			]);
			expect(library.largest.map((item) => item.infoHash)).toEqual([
				"aa",
				"bb",
				"cc",
			]);
			expect(
				library.mostUploaded.map((item) => [item.infoHash, item.isRemoved]),
			).toEqual([
				["dd", true],
				["aa", false],
			]);
			expect(library.rare.count).toBe(2);
			expect(library.rare.rarest).toMatchObject({ name: "bb", seeds: 0 });
			expect(library.catalog).toEqual({ count: 3, sizeBytes: 2005 });
			expect(await repo.averageFilmBytes(PRESETS)).toBe(300);
		});
	});

	test("disk takes the last reading of each local day and its trend", async () => {
		await db
			.insert(transferHourlyStats)
			.values(
				Array.from({ length: 5 * 24 }, (_, index) =>
					hourRow(
						new Date(Date.UTC(2026, 11, 18) + index * 3_600_000).toISOString(),
						{ freeSpaceBytes: 24_000 - index * 10 },
					),
				),
			);
		const disk = await repo.disk({ timezone: "UTC", now: NOW });
		expect(disk.days).toEqual([
			{ date: "2026-12-18", freeBytes: 23_770 },
			{ date: "2026-12-19", freeBytes: 23_530 },
			{ date: "2026-12-20", freeBytes: 23_290 },
			{ date: "2026-12-21", freeBytes: 23_050 },
			{ date: "2026-12-22", freeBytes: 22_810 },
		]);
		expect(disk.trend?.bytesPerDay).toBeCloseTo(-240, 3);
		expect(disk.trend?.spanDays).toBeCloseTo(119 / 24, 5);
		expect(disk.latestFreeBytes).toBe(22_810);
		expect(disk.since).toBe("2026-12-18T00:00:00Z");
	});

	describe("waiting", () => {
		const HOUR = 3_600_000;
		const at = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * HOUR);

		function watch(
			id: string,
			createdAt: Date,
			values: Partial<typeof titleWatches.$inferInsert> = {},
		): typeof titleWatches.$inferInsert {
			return {
				id,
				titleId: `tmdb:films:${id}`,
				titleName: `Film ${id}`,
				kind: "films",
				watch: "completed",
				source: "manual",
				createdAt,
				...values,
			};
		}

		function event(
			titleId: string,
			kind: TitleWatchEventKind,
			createdAt: Date,
		): typeof titleWatchEvents.$inferInsert {
			return {
				id: crypto.randomUUID(),
				titleId: `tmdb:films:${titleId}`,
				topicUrl: `topic-${titleId}`,
				kind,
				createdAt,
			};
		}

		test("is empty without watches", async () => {
			expect(await repo.waiting(NOW)).toEqual({
				fulfilled: 0,
				waitingNow: 0,
				updatesFound: 0,
				medianDownloadSeconds: null,
				waits: null,
				longestWaiting: null,
			});
		});

		test("measures waits from the first release found after waiting began", async () => {
			await db
				.insert(titleWatches)
				.values([
					watch("1", at(100)),
					watch("2", at(50)),
					watch("3", at(30), { watch: "waiting" }),
					watch("4", at(90), { watch: "waiting" }),
				]);
			await db.insert(titleWatchEvents).values([
				event("1", "download-started", at(90)),
				event("1", "download-started", at(20)),
				event("1", "downloaded", at(88)),
				event("2", "download-started", at(48)),
				event("2", "torrent-updated", at(40)),
				// Taken off the list since: counts as fulfilled, its wait is gone.
				event("9", "download-started", at(10)),
				// From an earlier wait for the same Title.
				event("3", "download-started", at(200)),
			]);
			expect(await repo.waiting(NOW)).toEqual({
				fulfilled: 4,
				waitingNow: 2,
				updatesFound: 1,
				medianDownloadSeconds: 2 * 3600,
				waits: {
					count: 2,
					medianSeconds: 6 * 3600,
					fastest: { name: "Film 2", seconds: 2 * 3600 },
					slowest: { name: "Film 1", seconds: 10 * 3600 },
				},
				longestWaiting: { name: "Film 4", seconds: 90 * 3600 },
			});
		});
	});

	test("workers count finished runs and list the recent ones in order", async () => {
		await db.insert(workerRuns).values(
			Array.from({ length: 40 }, (_, index) => ({
				id: `run-${index}`,
				workerId: "watchlist-search",
				trigger: "scheduled" as const,
				status: index === 39 ? ("failed" as const) : ("succeeded" as const),
				startedAt: new Date(NOW.getTime() + index * 60_000),
				finishedAt: new Date(NOW.getTime() + index * 60_000 + 4000),
				error: index === 39 ? "boom" : null,
			})),
		);
		await db.insert(workerRuns).values({
			id: "now",
			workerId: "watchlist-search",
			trigger: "manual",
			status: "running",
			startedAt: new Date(NOW.getTime() + 3_600_000),
		});
		const [worker] = await repo.workers();
		expect(worker).toMatchObject({
			workerId: "watchlist-search",
			runs: 40,
			succeeded: 39,
			averageSeconds: 4,
		});
		expect(worker?.recent).toHaveLength(30);
		expect(worker?.recent.at(-1)).toEqual({
			startedAt: "2026-12-23T10:59:00Z",
			succeeded: false,
			error: "boom",
		});
	});

	test("peakSpeeds ignores idle logs", async () => {
		expect(await repo.peakSpeeds()).toEqual({
			peakDownloadSpeed: null,
			peakUploadSpeed: null,
		});
		await db.insert(transferDailySpeedStats).values([
			{ day: "2026-12-01", maxDownloadSpeed: 5 },
			{ day: "2026-12-02", maxDownloadSpeed: 9 },
		]);
		expect(await repo.peakSpeeds()).toEqual({
			peakDownloadSpeed: { date: "2026-12-02", value: 9 },
			peakUploadSpeed: null,
		});
	});
});
