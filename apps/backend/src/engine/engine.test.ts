import { describe, expect, test } from "bun:test";

import {
	DEFAULT_DOWNLOADS_CONFIG,
	type DownloadsConfig,
} from "../settings/downloads-config";
import { createEngine, type EngineDeps } from "./engine";
import type { EngineTorrentMeta } from "./engine-torrent.repository";
import { EngineRequestError, EngineUnavailableError } from "./engine.types";
import {
	type AddTorrentOptions,
	createRqbitClient,
	type RqbitClient,
} from "./rqbit.client";
import type {
	RqbitLimits,
	RqbitSessionStats,
	RqbitTorrentDetails,
} from "./rqbit.types";
import type { CounterState } from "./transfer-counters";

const HASH = "aa".repeat(20);
const TB = 1_000_000_000_000;

function deferredPromise<T>() {
	let resolve!: (value: T) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

async function flushMicrotasks(times = 20): Promise<void> {
	for (let i = 0; i < times; i++) {
		await Promise.resolve();
	}
}

function detailsFixture(
	overrides: Partial<RqbitTorrentDetails> = {},
): RqbitTorrentDetails {
	return {
		info_hash: HASH,
		name: "Show S01",
		output_folder: "/downloads/series/Show S01",
		files: [
			{
				name: "Show.S01E01.mkv",
				components: ["Show S01", "Show.S01E01.mkv"],
				length: 1000,
				included: true,
			},
			{
				name: "Show.S01E02.mkv",
				components: ["Show S01", "Show.S01E02.mkv"],
				length: 1000,
				included: true,
			},
		],
		stats: {
			state: "live",
			file_progress: [500, 0],
			error: null,
			progress_bytes: 500,
			uploaded_bytes: 0,
			total_bytes: 2000,
			finished: false,
			live: {
				download_speed: { mbps: 1 },
				upload_speed: { mbps: 0 },
			},
		},
		...overrides,
	};
}

type FakeClient = RqbitClient & {
	/** The live list `listTorrents()` returns; mutable so a test can simulate torrents appearing/disappearing. */
	torrents: RqbitTorrentDetails[];
	addCalls: Array<{ body: Uint8Array | string; opts: AddTorrentOptions }>;
	pauseCalls: string[];
	startCalls: string[];
	forgetCalls: string[];
	deleteCalls: string[];
	setLimitsCalls: RqbitLimits[];
};

function createFakeClient(
	opts: {
		torrents?: RqbitTorrentDetails[];
		previewDetails?: RqbitTorrentDetails;
		addDetails?: RqbitTorrentDetails;
		addError?: Error;
		sessionStats?: RqbitSessionStats;
		limits?: RqbitLimits;
	} = {},
): FakeClient {
	const torrents = opts.torrents ? [...opts.torrents] : [];
	const addCalls: Array<{
		body: Uint8Array | string;
		opts: AddTorrentOptions;
	}> = [];
	const pauseCalls: string[] = [];
	const startCalls: string[] = [];
	const forgetCalls: string[] = [];
	const deleteCalls: string[] = [];
	const setLimitsCalls: RqbitLimits[] = [];
	let limits: RqbitLimits = opts.limits ?? {
		download_bps: null,
		upload_bps: null,
	};

	return {
		torrents,
		addCalls,
		pauseCalls,
		startCalls,
		forgetCalls,
		deleteCalls,
		setLimitsCalls,
		async listTorrents() {
			return torrents;
		},
		async add(body, addOpts) {
			addCalls.push({ body, opts: addOpts });
			if (addOpts.listOnly) {
				return opts.previewDetails ?? detailsFixture();
			}
			if (opts.addError) {
				throw opts.addError;
			}
			return opts.addDetails ?? opts.previewDetails ?? detailsFixture();
		},
		async pause(hash) {
			pauseCalls.push(hash);
		},
		async start(hash) {
			startCalls.push(hash);
		},
		async forget(hash) {
			forgetCalls.push(hash);
		},
		async deleteWithFiles(hash) {
			deleteCalls.push(hash);
		},
		async updateOnlyFiles() {},
		async sessionStats() {
			return (
				opts.sessionStats ?? {
					counters: { fetched_bytes: 0, uploaded_bytes: 0 },
					download_speed: { mbps: 0 },
					upload_speed: { mbps: 0 },
				}
			);
		},
		async getLimits() {
			return limits;
		},
		async setLimits(l) {
			setLimitsCalls.push(l);
			limits = l;
		},
		async ping() {
			return true;
		},
	};
}

type FakeRepo = EngineDeps["repo"] & {
	metaRows: Map<string, EngineTorrentMeta>;
	setSnapshot(
		snapshot: { downloadedBytes: number; uploadedBytes: number } | null,
	): void;
};

function createFakeRepo(): FakeRepo {
	const meta = new Map<string, EngineTorrentMeta>();
	let counters: CounterState | null = null;
	let snapshot: { downloadedBytes: number; uploadedBytes: number } | null =
		null;

	return {
		metaRows: meta,
		setSnapshot(s) {
			snapshot = s;
		},
		async listMeta() {
			return new Map(meta);
		},
		async getMeta(hash) {
			return meta.get(hash.toLowerCase()) ?? null;
		},
		async upsertMeta(hash, m) {
			const key = hash.toLowerCase();
			const existing = meta.get(key);
			meta.set(key, {
				topicId: m.topicId,
				folderPresetId: m.folderPresetId,
				addedAt: m.addedAt ?? existing?.addedAt ?? new Date(0),
				completedAt: existing?.completedAt ?? null,
			});
		},
		async deleteMeta(hashes) {
			for (const hash of hashes) {
				meta.delete(hash.toLowerCase());
			}
		},
		async markCompleted(hash, at) {
			const key = hash.toLowerCase();
			const row = meta.get(key);
			if (row && row.completedAt === null) {
				meta.set(key, { ...row, completedAt: at });
			}
		},
		async loadCounters() {
			return counters;
		},
		async saveCounters(state) {
			counters = state;
		},
		async latestTransferSnapshot() {
			return snapshot;
		},
	};
}

function createTestEngine(overrides: {
	client?: FakeClient;
	repo?: FakeRepo;
	status?: {
		state: "starting" | "ready" | "unavailable";
		error: string | null;
	};
	loadDownloads?: () => Promise<DownloadsConfig>;
	saveDownloads?: (config: DownloadsConfig) => Promise<void>;
	now?: () => number;
}) {
	const client = overrides.client ?? createFakeClient();
	const repo = overrides.repo ?? createFakeRepo();
	const status = overrides.status ?? { state: "ready" as const, error: null };

	const engine = createEngine({
		client,
		repo,
		supervisorStatus: () => status,
		loadDownloads:
			overrides.loadDownloads ?? (async () => DEFAULT_DOWNLOADS_CONFIG),
		saveDownloads: overrides.saveDownloads ?? (async () => {}),
		downloadsDir: "/downloads",
		statfs: async () => ({ bavail: 100, bsize: 4096 }),
		now: overrides.now ?? (() => 0),
	});

	return { engine, client, repo };
}

describe("createEngine", () => {
	test("a torrent with no meta row lists with topicId: null", async () => {
		const { engine } = createTestEngine({
			client: createFakeClient({ torrents: [detailsFixture()] }),
		});

		const list = await engine.listTorrents();

		expect(list).toHaveLength(1);
		expect(list[0]?.topicId).toBeNull();
	});

	describe("addTorrent", () => {
		test("multi-file tv torrent resolves to the preset path, upserts meta with the topicId, and pauses when requested", async () => {
			const { engine, client, repo } = createTestEngine({
				client: createFakeClient({ previewDetails: detailsFixture() }),
			});

			const result = await engine.addTorrent({
				source: { kind: "magnet", uri: `magnet:?xt=urn:btih:${HASH}` },
				target: { presetKind: "tv" },
				topicId: "topic-1",
				paused: true,
			});

			expect(result.infoHash).toBe(HASH);
			expect(client.addCalls).toHaveLength(2);
			expect(client.addCalls[0]?.opts.listOnly).toBe(true);
			expect(client.addCalls[1]?.opts.outputFolder).toBe(
				"/downloads/series/Show S01",
			);
			expect(client.pauseCalls).toEqual([HASH]);
			expect(repo.metaRows.get(HASH)?.topicId).toBe("topic-1");
		});

		test("does not pause when paused is not set", async () => {
			const { engine, client } = createTestEngine({
				client: createFakeClient({ previewDetails: detailsFixture() }),
			});

			await engine.addTorrent({
				source: { kind: "magnet", uri: `magnet:?xt=urn:btih:${HASH}` },
				target: { presetKind: "tv" },
				topicId: "topic-1",
			});

			expect(client.pauseCalls).toEqual([]);
		});

		test("a failing client.add leaves no meta row", async () => {
			const { engine, repo } = createTestEngine({
				client: createFakeClient({
					previewDetails: detailsFixture(),
					addError: new Error("rqbit refused"),
				}),
			});

			await expect(
				engine.addTorrent({
					source: { kind: "magnet", uri: `magnet:?xt=urn:btih:${HASH}` },
					target: { presetKind: "tv" },
					topicId: "topic-1",
				}),
			).rejects.toThrow("rqbit refused");

			expect(repo.metaRows.has(HASH)).toBe(false);
		});

		test("a pause failure after a successful add does not delete the meta row", async () => {
			const client = createFakeClient({ previewDetails: detailsFixture() });
			client.pause = async () => {
				throw new Error("rqbit refused to pause");
			};
			const { engine, repo } = createTestEngine({ client });

			await expect(
				engine.addTorrent({
					source: { kind: "magnet", uri: `magnet:?xt=urn:btih:${HASH}` },
					target: { presetKind: "tv" },
					topicId: "topic-1",
					paused: true,
				}),
			).rejects.toThrow("rqbit refused to pause");

			// The torrent really was added to rqbit; losing its meta row would strand it with no
			// topic link forever, so it must survive a pause failure.
			expect(repo.metaRows.get(HASH)?.topicId).toBe("topic-1");
		});

		test("re-adding a known hash with topicId: null keeps the existing topicId and folderPresetId", async () => {
			const { engine, repo } = createTestEngine({
				client: createFakeClient({ previewDetails: detailsFixture() }),
			});
			await repo.upsertMeta(HASH, {
				topicId: "topic-1",
				folderPresetId: "preset-1",
			});

			await engine.addTorrent({
				source: { kind: "magnet", uri: `magnet:?xt=urn:btih:${HASH}` },
				target: { outputFolder: "/downloads/manual" },
				topicId: null,
			});

			expect(repo.metaRows.get(HASH)?.topicId).toBe("topic-1");
			expect(repo.metaRows.get(HASH)?.folderPresetId).toBe("preset-1");
		});

		test("re-adding a known hash with an explicit topicId overrides the existing one", async () => {
			const { engine, repo } = createTestEngine({
				client: createFakeClient({ previewDetails: detailsFixture() }),
			});
			await repo.upsertMeta(HASH, {
				topicId: "topic-1",
				folderPresetId: "preset-1",
			});

			await engine.addTorrent({
				source: { kind: "magnet", uri: `magnet:?xt=urn:btih:${HASH}` },
				target: { presetKind: "tv" },
				topicId: "topic-2",
			});

			expect(repo.metaRows.get(HASH)?.topicId).toBe("topic-2");
		});

		test("a failing re-add of a known hash restores the previous row instead of deleting it", async () => {
			const { engine, repo } = createTestEngine({
				client: createFakeClient({
					previewDetails: detailsFixture(),
					addError: new Error("rqbit refused"),
				}),
			});
			await repo.upsertMeta(HASH, {
				topicId: "topic-1",
				folderPresetId: "preset-1",
			});

			await expect(
				engine.addTorrent({
					source: { kind: "magnet", uri: `magnet:?xt=urn:btih:${HASH}` },
					target: { presetKind: "tv" },
					topicId: null,
				}),
			).rejects.toThrow("rqbit refused");

			expect(repo.metaRows.get(HASH)?.topicId).toBe("topic-1");
			expect(repo.metaRows.get(HASH)?.folderPresetId).toBe("preset-1");
		});

		test("an in-flight add is never swept, even once it has been absent long enough and ready long enough", async () => {
			let nowMs = 0;
			const addGate = deferredPromise<RqbitTorrentDetails>();
			const client = createFakeClient({ previewDetails: detailsFixture() });
			const originalAdd = client.add.bind(client);
			client.add = async (
				body: Uint8Array | string,
				addOpts: AddTorrentOptions,
			) => {
				if (addOpts.listOnly) {
					return originalAdd(body, addOpts);
				}
				client.addCalls.push({ body, opts: addOpts });
				return addGate.promise;
			};
			const { engine, repo } = createTestEngine({ client, now: () => nowMs });

			// Establish readySinceMs at t=0 before anything else happens.
			await engine.listTorrents();

			const addPromise = engine.addTorrent({
				source: { kind: "magnet", uri: `magnet:?xt=urn:btih:${HASH}` },
				target: { presetKind: "tv" },
				topicId: "topic-1",
			});
			await flushMicrotasks();
			expect(repo.metaRows.has(HASH)).toBe(true);

			// Far past both orphan-sweep thresholds (3 absences, 5 minutes ready), yet the torrent
			// still isn't in rqbit's list because the add hasn't resolved (e.g. a slow magnet).
			nowMs = 10 * 60 * 1000;
			await engine.listTorrents();
			await engine.listTorrents();
			await engine.listTorrents();
			expect(repo.metaRows.has(HASH)).toBe(true);

			addGate.resolve(detailsFixture());
			await addPromise;

			// Once the add has actually finished, the hash is no longer protected: if rqbit still
			// never reports it, the normal sweep rules apply again.
			await engine.listTorrents();
			await engine.listTorrents();
			await engine.listTorrents();
			expect(repo.metaRows.has(HASH)).toBe(false);
		});
	});

	test("stall: zero speed at t=0 and t=31s reports stalled on the second list", async () => {
		let nowMs = 0;
		const stalledDetails = detailsFixture({
			stats: {
				state: "live",
				file_progress: [0],
				error: null,
				progress_bytes: 0,
				uploaded_bytes: 0,
				total_bytes: 1000,
				finished: false,
				live: {
					download_speed: { mbps: 0 },
					upload_speed: { mbps: 0 },
				},
			},
		});
		const { engine, repo } = createTestEngine({
			client: createFakeClient({ torrents: [stalledDetails] }),
			now: () => nowMs,
		});
		await repo.upsertMeta(HASH, { topicId: "topic-1", folderPresetId: null });

		const first = await engine.listTorrents();
		expect(first[0]?.stateKind).toBe("downloading");

		nowMs = 31_000;
		const second = await engine.listTorrents();
		expect(second[0]?.stateKind).toBe("stalled");
	});

	test("listTorrents marks completed_at the first time a torrent finishes", async () => {
		const finished = detailsFixture({
			stats: {
				state: "live",
				file_progress: [1],
				error: null,
				progress_bytes: 2000,
				uploaded_bytes: 0,
				total_bytes: 2000,
				finished: true,
				live: {
					download_speed: { mbps: 0 },
					upload_speed: { mbps: 0 },
				},
			},
		});
		const { engine, repo } = createTestEngine({
			client: createFakeClient({ torrents: [finished] }),
			now: () => 5000,
		});
		await repo.upsertMeta(HASH, { topicId: "topic-1", folderPresetId: null });

		await engine.listTorrents();

		expect(repo.metaRows.get(HASH)?.completedAt).toEqual(new Date(5000));
	});

	test("a restart that no call observes as unavailable still resets the 5-minute orphan guard, via applySavedLimits", async () => {
		let nowMs = 0;
		const client = createFakeClient({ torrents: [detailsFixture()] });
		const { engine, repo } = createTestEngine({ client, now: () => nowMs });
		await repo.upsertMeta(HASH, { topicId: "topic-1", folderPresetId: null });

		await engine.listTorrents(); // readySinceMs = 0

		// Simulate an rqbit restart that no call ever observed as "unavailable": the supervisor's
		// onReady fires again (applySavedLimits), and the torrent briefly stops being reported.
		nowMs = 10 * 60 * 1000;
		client.torrents.length = 0;
		await engine.applySavedLimits();

		// Without the fix, readySinceMs would still be the stale t=0, so `nowMs - readySinceMs`
		// is already past 5 minutes and these 3 empty lists would sweep the row immediately.
		await engine.listTorrents();
		await engine.listTorrents();
		await engine.listTorrents();
		expect(repo.metaRows.has(HASH)).toBe(true);

		// Still within 5 minutes of the *new* readySinceMs (10 min): kept.
		nowMs += 4 * 60 * 1000;
		await engine.listTorrents();
		expect(repo.metaRows.has(HASH)).toBe(true);

		// Past 5 minutes of the new readySinceMs: now eligible for the sweep.
		nowMs += 2 * 60 * 1000;
		await engine.listTorrents();
		expect(repo.metaRows.has(HASH)).toBe(false);
	});

	describe("getTransferStats", () => {
		test("with no counter row, seeds totals from the last snapshot", async () => {
			const { engine, repo } = createTestEngine({
				client: createFakeClient({
					sessionStats: {
						counters: { fetched_bytes: 1000, uploaded_bytes: 200 },
						download_speed: { mbps: 0 },
						upload_speed: { mbps: 0 },
					},
				}),
			});
			repo.setSnapshot({ downloadedBytes: 5 * TB, uploadedBytes: 1 * TB });

			const stats = await engine.getTransferStats();

			expect(stats.downloadedBytes).toBe(5 * TB + 1000);
			expect(stats.uploadedBytes).toBe(1 * TB + 200);
		});

		test("a timed-out call releases the mutex: the next call goes through", async () => {
			let hang = true;
			const client = createRqbitClient({
				baseUrl: "http://127.0.0.1:3030",
				requestTimeoutMs: 20,
				fetch: (async () => {
					if (hang) {
						return new Promise<Response>(() => {});
					}
					return new Response(
						JSON.stringify({
							counters: { fetched_bytes: 42, uploaded_bytes: 0 },
							download_speed: { mbps: 0 },
							upload_speed: { mbps: 0 },
						}),
					);
				}) as unknown as typeof fetch,
			});
			const { engine } = createTestEngine({
				client: Object.assign(createFakeClient(), {
					sessionStats: () => client.sessionStats(),
				}),
			});

			await expect(engine.getTransferStats()).rejects.toBeInstanceOf(
				EngineUnavailableError,
			);
			hang = false;
			const stats = await engine.getTransferStats();

			expect(stats.downloadedBytes).toBe(42);
		});

		test("a counter reset between two calls never lowers downloadedBytes", async () => {
			let fetchedBytes = 10_000;
			const client = createFakeClient({});
			client.sessionStats = async () => ({
				counters: { fetched_bytes: fetchedBytes, uploaded_bytes: 0 },
				download_speed: { mbps: 0 },
				upload_speed: { mbps: 0 },
			});
			const { engine } = createTestEngine({ client });

			const first = await engine.getTransferStats();
			fetchedBytes = 500; // rqbit restarted; its session counter reset to a small value
			const second = await engine.getTransferStats();

			expect(second.downloadedBytes).toBeGreaterThanOrEqual(
				first.downloadedBytes,
			);
			expect(second.downloadedBytes).toBe(first.downloadedBytes + 500);
		});

		test("two concurrent calls are serialized: the second never reads counters until the first has saved them", async () => {
			const order: string[] = [];
			const firstLoadGate = deferredPromise<void>();
			let loadCount = 0;
			const { engine, repo } = createTestEngine({
				client: createFakeClient({
					sessionStats: {
						counters: { fetched_bytes: 1000, uploaded_bytes: 0 },
						download_speed: { mbps: 0 },
						upload_speed: { mbps: 0 },
					},
				}),
			});
			const originalLoadCounters = repo.loadCounters.bind(repo);
			repo.loadCounters = async () => {
				loadCount += 1;
				order.push("load");
				if (loadCount === 1) {
					await firstLoadGate.promise;
				}
				return originalLoadCounters();
			};
			const originalSaveCounters = repo.saveCounters.bind(repo);
			repo.saveCounters = async (state) => {
				order.push("save");
				return originalSaveCounters(state);
			};

			const first = engine.getTransferStats();
			await flushMicrotasks();
			const second = engine.getTransferStats();
			await flushMicrotasks();

			// The second call must not have started reading counters while the first is still
			// mid-flight: without the mutex, both loads would race ahead of either save.
			expect(order).toEqual(["load"]);

			firstLoadGate.resolve();
			await Promise.all([first, second]);

			expect(order).toEqual(["load", "save", "load", "save"]);
		});
	});

	test("applySavedLimits sends the saved limits to client.setLimits", async () => {
		const config: DownloadsConfig = {
			...DEFAULT_DOWNLOADS_CONFIG,
			limits: { downloadBps: 1_048_576, uploadBps: null },
		};
		const { engine, client } = createTestEngine({
			loadDownloads: async () => config,
		});

		await engine.applySavedLimits();

		expect(client.setLimitsCalls).toEqual([
			{ download_bps: 1_048_576, upload_bps: null },
		]);
	});

	describe("resume", () => {
		test("a torrent rqbit reports as already live counts as resumed", async () => {
			const client = createFakeClient();
			const started: string[] = [];
			client.start = async (hash) => {
				if (hash === HASH) {
					throw new EngineRequestError(
						400,
						'{"error_kind":"internal_error","human_readable":"torrent is already live","status":400}',
					);
				}
				started.push(hash);
			};
			const { engine } = createTestEngine({ client });

			await engine.resume([HASH, "bb".repeat(20)]);

			expect(started).toEqual(["bb".repeat(20)]);
		});

		test("other start errors still reject", async () => {
			const client = createFakeClient();
			client.start = async () => {
				throw new EngineRequestError(400, "some other problem");
			};
			const { engine } = createTestEngine({ client });

			await expect(engine.resume([HASH])).rejects.toBeInstanceOf(
				EngineRequestError,
			);
		});
	});

	test("when status is unavailable, listTorrents rejects with EngineUnavailableError", async () => {
		const { engine } = createTestEngine({
			status: { state: "unavailable", error: "rqbit is down" },
		});

		await expect(engine.listTorrents()).rejects.toBeInstanceOf(
			EngineUnavailableError,
		);
	});

	test("status() never throws, regardless of supervisor state", () => {
		const { engine } = createTestEngine({
			status: { state: "unavailable", error: "rqbit is down" },
		});

		expect(engine.status()).toEqual({
			state: "unavailable",
			error: "rqbit is down",
		});
	});
});
