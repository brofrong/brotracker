import { describe, expect, test } from "bun:test";

import {
	DEFAULT_DOWNLOADS_CONFIG,
	type DownloadsConfig,
} from "../settings/downloads-config";
import { createEngine, type EngineDeps } from "./engine";
import {
	EMPTY_FILE_STATE,
	type EngineTorrentMeta,
	type TorrentFileState,
} from "./engine-torrent.repository";
import {
	EngineRequestError,
	EngineUnavailableError,
	type ManualAddInput,
	TorrentExistsError,
} from "./engine.types";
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
	updateOnlyFilesCalls: number[][];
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
	const updateOnlyFilesCalls: number[][] = [];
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
		updateOnlyFilesCalls,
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
		async updateOnlyFiles(_hash, files) {
			updateOnlyFilesCalls.push(files);
		},
		async details() {
			return detailsFixture();
		},
		async statsV1() {
			return detailsFixture().stats!;
		},
		async peerStats() {
			return { peers: {} };
		},
		async metadata() {
			return new Uint8Array();
		},
		async stream() {
			return new Response();
		},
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
	fileStates: Map<string, TorrentFileState>;
	setSnapshot(
		snapshot: { downloadedBytes: number; uploadedBytes: number } | null,
	): void;
};

function createFakeRepo(): FakeRepo {
	const meta = new Map<string, EngineTorrentMeta>();
	const fileStates = new Map<string, TorrentFileState>();
	let counters: CounterState | null = null;
	let snapshot: { downloadedBytes: number; uploadedBytes: number } | null =
		null;

	return {
		metaRows: meta,
		fileStates,
		async listFileStates() {
			return new Map(fileStates);
		},
		async getFileState(hash) {
			return fileStates.get(hash) ?? EMPTY_FILE_STATE;
		},
		async saveFileState(hash, patch) {
			fileStates.set(hash, {
				...(fileStates.get(hash) ?? EMPTY_FILE_STATE),
				...patch,
			});
		},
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
				fileStates.delete(hash.toLowerCase());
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
	fs?: EngineDeps["fs"];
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
		fs: overrides.fs ?? { unlink: async () => {}, rmdir: async () => {} },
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

		test("adds into the folder the user picked; an unknown one is refused", async () => {
			const { engine, client, repo } = createTestEngine({
				client: createFakeClient({ previewDetails: detailsFixture() }),
			});
			const source = {
				kind: "magnet" as const,
				uri: `magnet:?xt=urn:btih:${HASH}`,
			};

			await expect(
				engine.addTorrent({
					source,
					target: { presetId: "gone" },
					topicId: null,
				}),
			).rejects.toThrow(RangeError);
			expect(repo.metaRows.has(HASH)).toBe(false);

			await engine.addTorrent({
				source,
				target: { presetId: "series" },
				topicId: null,
			});
			expect(client.addCalls.at(-1)?.opts.outputFolder).toBe(
				"/downloads/series/Show S01",
			);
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

	describe("addManual", () => {
		const input: ManualAddInput = {
			source: { kind: "magnet", uri: `magnet:?xt=urn:btih:${HASH}` },
			presetId: "films",
			subfolder: "Dune (2021)",
			onlyFiles: null,
			paused: false,
		};

		test("adds into the preset subfolder and records the preset", async () => {
			const { engine, client, repo } = createTestEngine({});

			const result = await engine.addManual({ ...input, onlyFiles: [1] });

			expect(result).toEqual({ infoHash: HASH });
			expect(client.addCalls[1]?.opts).toEqual({
				outputFolder: "/downloads/films/Dune (2021)",
				onlyFiles: [1],
			});
			expect(client.pauseCalls).toEqual([]);
			expect(repo.metaRows.get(HASH)).toMatchObject({
				topicId: null,
				folderPresetId: "films",
			});
		});

		test("rejects a torrent that is already in the engine", async () => {
			const client = createFakeClient({ torrents: [detailsFixture()] });
			const { engine, repo } = createTestEngine({ client });

			await expect(engine.addManual(input)).rejects.toBeInstanceOf(
				TorrentExistsError,
			);
			expect(client.addCalls).toHaveLength(1);
			expect(client.addCalls[0]?.opts.listOnly).toBe(true);
			expect(repo.metaRows.size).toBe(0);
		});

		test.each<[string, Partial<ManualAddInput>]>([
			["an escaping subfolder", { subfolder: "../../etc" }],
			["an unknown preset", { presetId: "nope" }],
			["an empty selection", { onlyFiles: [] }],
		])("rejects %s before touching rqbit or the DB", async (_, patch) => {
			const { engine, client, repo } = createTestEngine({});

			await expect(
				engine.addManual({ ...input, ...patch }),
			).rejects.toBeInstanceOf(RangeError);
			expect(client.addCalls).toHaveLength(0);
			expect(repo.metaRows.size).toBe(0);
		});

		test("rejects a file index the torrent does not have", async () => {
			const { engine, client, repo } = createTestEngine({});

			await expect(
				engine.addManual({ ...input, onlyFiles: [2] }),
			).rejects.toBeInstanceOf(RangeError);
			expect(client.addCalls).toHaveLength(1);
			expect(repo.metaRows.size).toBe(0);
		});

		test("paused adds and then pauses", async () => {
			const { engine, client } = createTestEngine({});

			await engine.addManual({ ...input, paused: true });

			expect(client.addCalls).toHaveLength(2);
			expect(client.pauseCalls).toEqual([HASH]);
		});
	});

	describe("previewTorrent", () => {
		const source = { kind: "magnet", uri: "magnet:?xt=x" } as const;

		test("flags a torrent that is already added", async () => {
			const known = createTestEngine({
				client: createFakeClient({ torrents: [detailsFixture()] }),
			});
			const fresh = createTestEngine({});

			expect((await known.engine.previewTorrent(source)).alreadyAdded).toBe(
				true,
			);
			expect((await fresh.engine.previewTorrent(source)).alreadyAdded).toBe(
				false,
			);
		});

		test("strips pad files, keeps indices and flags file kinds", async () => {
			const file = (components: string[], length: number) => ({
				name: components.at(-1)!,
				components,
				length,
				included: true,
			});
			const { engine } = createTestEngine({
				client: createFakeClient({
					previewDetails: detailsFixture({
						files: [
							file(["a.mkv"], 1000),
							file([".pad", "5"], 5),
							file(["sample.mkv"], 10),
						],
					}),
				}),
			});

			const preview = await engine.previewTorrent(source);

			expect(preview.files).toEqual([
				{
					index: 0,
					path: ["a.mkv"],
					length: 1000,
					playable: true,
					isSample: false,
				},
				{
					index: 2,
					path: ["sample.mkv"],
					length: 10,
					playable: true,
					isSample: true,
				},
			]);
		});
	});

	test("freeSpaceByPreset reports null for a missing folder", async () => {
		const engine = createEngine({
			client: createFakeClient(),
			repo: createFakeRepo(),
			supervisorStatus: () => ({ state: "ready", error: null }),
			loadDownloads: async () => DEFAULT_DOWNLOADS_CONFIG,
			saveDownloads: async () => {},
			downloadsDir: "/downloads",
			statfs: async (dir) => {
				if (dir === "/downloads/series") {
					throw new Error("ENOENT");
				}
				return { bavail: 100, bsize: 4096 };
			},
			fs: { unlink: async () => {}, rmdir: async () => {} },
			now: () => 0,
		});

		expect(await engine.freeSpaceByPreset()).toEqual([
			{ presetId: "films", freeBytes: 409_600 },
			{ presetId: "series", freeBytes: null },
		]);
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

const paddedFiles = [
	{ name: "a.mkv", components: ["a.mkv"], length: 1000, included: true },
	{ name: "1", components: [".pad", "1"], length: 1, included: true },
	{ name: "b.mkv", components: ["b.mkv"], length: 1000, included: false },
];

function clientWithPaddedFiles(): FakeClient {
	const client = createFakeClient();
	client.details = async () => detailsFixture({ files: paddedFiles });
	client.statsV1 = async () => ({
		...detailsFixture().stats!,
		file_progress: [700, 1, 30],
	});
	return client;
}

describe("torrentDetail", () => {
	test("drops pad files, keeps rqbit's indices and merges progress and meta", async () => {
		const { engine, repo } = createTestEngine({
			client: clientWithPaddedFiles(),
		});
		await repo.upsertMeta(HASH, {
			topicId: "topic-1",
			folderPresetId: "preset-1",
			addedAt: new Date(1000),
		});

		const detail = await engine.torrentDetail(HASH);

		expect(detail).toEqual({
			id: HASH,
			name: "Show S01",
			savePath: "/downloads/series/Show S01",
			folderPresetId: "preset-1",
			totalBytes: 2000,
			progressBytes: 500,
			uploadedBytes: 0,
			addedAt: new Date(1000),
			completedAt: null,
			topicId: "topic-1",
			topicUrl: null,
			files: [
				{
					index: 0,
					path: ["a.mkv"],
					length: 1000,
					included: true,
					progressBytes: 700,
					playable: true,
					isSample: false,
				},
				{
					index: 2,
					path: ["b.mkv"],
					length: 1000,
					included: false,
					progressBytes: 30,
					playable: true,
					isSample: false,
				},
			],
		});
	});

	test("returns null when rqbit does not know the torrent", async () => {
		const client = createFakeClient();
		client.details = async () => {
			throw new EngineRequestError(404, "torrent not found");
		};
		const { engine } = createTestEngine({ client });

		expect(await engine.torrentDetail(HASH)).toBeNull();
	});

	test.each([
		["rutracker:123", "https://rutracker.org/forum/viewtopic.php?t=123"],
		["123", "https://rutracker.org/forum/viewtopic.php?t=123"],
		[null, null],
		["not-a-topic", null],
	])("topicId %p gives topicUrl %p", async (topicId, topicUrl) => {
		const { engine, repo } = createTestEngine({
			client: clientWithPaddedFiles(),
		});
		await repo.upsertMeta(HASH, { topicId, folderPresetId: null });

		expect((await engine.torrentDetail(HASH))?.topicUrl).toBe(topicUrl);
	});
});

describe("setFiles", () => {
	test("passes rqbit's indices on", async () => {
		const { engine, client } = createTestEngine({
			client: clientWithPaddedFiles(),
		});

		await engine.setFiles(HASH, [0, 2]);

		expect(client.updateOnlyFilesCalls).toEqual([[0, 2]]);
	});

	test("rejects an empty selection without calling the client", async () => {
		const client = clientWithPaddedFiles();
		client.details = async () => {
			throw new Error("details must not be called");
		};
		const { engine } = createTestEngine({ client });

		await expect(engine.setFiles(HASH, [])).rejects.toThrow(
			new RangeError("onlyFiles must not be empty"),
		);
		expect(client.updateOnlyFilesCalls).toEqual([]);
	});

	test("rejects a pad file index and an index past the end", async () => {
		const { engine, client } = createTestEngine({
			client: clientWithPaddedFiles(),
		});

		await expect(engine.setFiles(HASH, [0, 1])).rejects.toBeInstanceOf(
			RangeError,
		);
		await expect(engine.setFiles(HASH, [3])).rejects.toBeInstanceOf(RangeError);
		expect(client.updateOnlyFilesCalls).toEqual([]);
	});
});

describe("peers", () => {
	test("maps rqbit peer stats", async () => {
		const client = createFakeClient();
		client.peerStats = async () => ({
			peers: {
				"1.2.3.4:6881": {
					counters: { fetched_bytes: 10, uploaded_bytes: 5 },
					state: "live",
					conn_kind: "tcp",
					client_name: "qBittorrent",
				},
				"5.6.7.8:1": {
					counters: { fetched_bytes: 0, uploaded_bytes: 0 },
					state: "live",
					conn_kind: null,
					client_name: null,
				},
			},
		});
		const { engine } = createTestEngine({ client });

		expect(await engine.peers(HASH)).toEqual([
			{
				address: "1.2.3.4:6881",
				client: "qBittorrent",
				connKind: "tcp",
				downloadedBytes: 10,
				uploadedBytes: 5,
			},
			{
				address: "5.6.7.8:1",
				client: null,
				connKind: null,
				downloadedBytes: 0,
				uploadedBytes: 0,
			},
		]);
	});

	test("returns [] for a torrent that is not live (412)", async () => {
		const client = createFakeClient();
		client.peerStats = async () => {
			throw new EngineRequestError(412, "torrent is not live");
		};
		const { engine } = createTestEngine({ client });

		expect(await engine.peers(HASH)).toEqual([]);
	});
});

describe("trackers", () => {
	test("reads them from the torrent metadata", async () => {
		const client = createFakeClient();
		client.metadata = async () =>
			new TextEncoder().encode("d8:announce12:http://a/anne");
		const { engine } = createTestEngine({ client });

		expect(await engine.trackers(HASH)).toEqual(["http://a/ann"]);
	});
});

describe("openStream", () => {
	test("hands rqbit's stream response back untouched", async () => {
		const client = createFakeClient();
		const upstream = new Response("bytes", { status: 206 });
		const calls: Parameters<RqbitClient["stream"]>[] = [];
		client.stream = async (...args) => {
			calls.push(args);
			return upstream;
		};
		const { engine } = createTestEngine({ client });
		const signal = new AbortController().signal;

		const response = await engine.openStream(HASH, 2, {
			range: "bytes=10-",
			method: "GET",
			signal,
		});

		expect(response).toBe(upstream);
		expect(calls).toEqual([
			[HASH, 2, { range: "bytes=10-", method: "GET", signal }],
		]);
	});

	test("refuses while the engine is down, without calling rqbit", async () => {
		const client = createFakeClient();
		let called = false;
		client.stream = async () => {
			called = true;
			return new Response();
		};
		const { engine } = createTestEngine({
			client,
			status: { state: "unavailable", error: null },
		});

		await expect(
			engine.openStream(HASH, 0, { method: "GET" }),
		).rejects.toBeInstanceOf(EngineUnavailableError);
		expect(called).toBe(false);
	});
});

describe("deleting files", () => {
	const OTHER = "bb".repeat(20);
	const NEXT = "cc".repeat(20);
	const FOLDER = "/downloads/tv/Show";

	const torrent = (
		hash: string,
		files: string[],
		folder = FOLDER,
	): RqbitTorrentDetails =>
		detailsFixture({
			info_hash: hash,
			output_folder: folder,
			files: files.map((name) => ({
				name,
				components: name.split("/"),
				length: 1,
				included: true,
			})),
		});

	/** A client whose list, details and forget agree with each other, and a disk that records. */
	function setup(torrents: RqbitTorrentDetails[], next?: RqbitTorrentDetails) {
		const client = createFakeClient({ torrents, previewDetails: next });
		const drop = (hash: string) => {
			const index = client.torrents.findIndex((t) => t.info_hash === hash);
			client.torrents.splice(index, 1);
		};
		const base = { ...client };
		client.details = async (hash) => {
			const found = client.torrents.find((t) => t.info_hash === hash);
			if (!found) throw new EngineRequestError(404, "not found");
			return found;
		};
		client.forget = async (hash) => {
			await base.forget(hash);
			drop(hash);
		};
		client.deleteWithFiles = async (hash) => {
			await base.deleteWithFiles(hash);
			drop(hash);
		};
		client.add = async (body, opts) => {
			const added = await base.add(body, opts);
			if (!opts.listOnly) client.torrents.push(added);
			return added;
		};
		const unlinked: string[] = [];
		const { engine, repo } = createTestEngine({
			client,
			fs: {
				unlink: async (file) => {
					unlinked.push(file);
				},
				rmdir: async () => {},
			},
		});
		return { client, engine, repo, unlinked };
	}

	const source = { kind: "bytes", bytes: new Uint8Array([1]) } as const;

	test("a torrent with files of its own is deleted with them by rqbit", async () => {
		const { client, engine, unlinked } = setup([
			torrent(HASH, ["E01.mkv"]),
			torrent(OTHER, ["E02.mkv"]),
		]);

		await engine.remove([HASH]);

		expect(client.deleteCalls).toEqual([HASH]);
		expect(client.forgetCalls).toEqual([]);
		expect(unlinked).toEqual([]);
	});

	test("a file another torrent also has stays on disk", async () => {
		const { client, engine, unlinked } = setup([
			torrent(HASH, ["E01.mkv", "E02.mkv"]),
			torrent(OTHER, ["Show/E02.mkv"], "/downloads/tv"),
		]);

		await engine.remove([HASH]);

		expect(client.deleteCalls).toEqual([]);
		expect(client.forgetCalls).toEqual([HASH]);
		expect(unlinked).toEqual([`${FOLDER}/E01.mkv`]);
	});

	test("two torrents sharing files, deleted together, leave nothing behind", async () => {
		const { client, engine, unlinked } = setup([
			torrent(HASH, ["E01.mkv", "E02.mkv"]),
			torrent(OTHER, ["E02.mkv"]),
		]);

		await engine.remove([HASH, OTHER]);

		expect(unlinked).toEqual([`${FOLDER}/E01.mkv`]);
		expect(client.deleteCalls).toEqual([OTHER]);
	});

	test("deletes nothing when a neighbour's files are unknown", async () => {
		const { client, engine, unlinked } = setup([
			torrent(HASH, ["E01.mkv"]),
			{ ...torrent(OTHER, []), files: undefined },
		]);

		await expect(engine.remove([HASH])).rejects.toThrow("did not list");

		expect([...client.deleteCalls, ...client.forgetCalls]).toEqual([]);
		expect(unlinked).toEqual([]);
	});

	test("replace deletes only what the new version no longer has", async () => {
		const { client, engine, repo, unlinked } = setup(
			[
				torrent(HASH, ["old.E01.mkv", "E02.mkv", "shared.srt"]),
				torrent(OTHER, ["shared.srt"]),
			],
			torrent(NEXT, ["new.E01.mkv", "E02.mkv", "E03.mkv"]),
		);

		await engine.replace(HASH, { source, topicId: "rutracker:1" });

		expect(client.addCalls.at(-1)?.opts.outputFolder).toBe(FOLDER);
		expect(repo.metaRows.get(NEXT)?.topicId).toBe("rutracker:1");
		expect(repo.metaRows.has(HASH)).toBe(false);
		expect(unlinked).toEqual([`${FOLDER}/old.E01.mkv`]);
	});

	test("replace does not bring back files deleted outside", async () => {
		const { client, engine, repo } = setup(
			[torrent(HASH, ["E01.mkv", "E02.mkv"])],
			torrent(NEXT, ["E01.mkv", "E02.mkv", "E03.mkv"]),
		);
		const state = { goneFiles: [`${FOLDER}/E01.mkv`], isKept: true };
		await repo.saveFileState(HASH, state);

		await engine.replace(HASH, { source, topicId: "rutracker:1" });

		expect(client.addCalls.at(-1)?.opts.onlyFiles).toEqual([1, 2]);
		expect(repo.fileStates.get(NEXT)).toMatchObject(state);
	});

	test("deleted files are deselected, and the torrent comes back without them", async () => {
		const { client, engine, repo } = setup([
			torrent(HASH, ["E01.mkv", "E02.mkv", "E03.mkv"]),
		]);
		await repo.saveFileState(HASH, {
			seenFiles: [`${FOLDER}/E01.mkv`, `${FOLDER}/E02.mkv`],
		});

		await engine.excludeGoneFiles(HASH, [`${FOLDER}/E02.mkv`]);

		expect(client.updateOnlyFilesCalls).toEqual([[0, 2]]);
		expect(repo.fileStates.get(HASH)).toMatchObject({
			seenFiles: [`${FOLDER}/E01.mkv`],
			goneFiles: [`${FOLDER}/E02.mkv`],
		});
	});

	test("refuses to deselect the last file", async () => {
		const { client, engine } = setup([torrent(HASH, ["E01.mkv"])]);

		await expect(
			engine.excludeGoneFiles(HASH, [`${FOLDER}/E01.mkv`]),
		).rejects.toBeInstanceOf(RangeError);
		expect(client.updateOnlyFilesCalls).toEqual([]);
	});

	test("choosing a deleted file again adds the torrent anew", async () => {
		const { client, engine, repo } = setup([
			torrent(HASH, ["E01.mkv", "E02.mkv"]),
		]);
		await repo.saveFileState(HASH, { goneFiles: [`${FOLDER}/E02.mkv`] });

		await engine.setFiles(HASH, [0, 1]);

		expect(client.updateOnlyFilesCalls).toEqual([]);
		expect(client.forgetCalls).toEqual([HASH]);
		expect(client.addCalls.at(-1)?.opts).toMatchObject({
			outputFolder: FOLDER,
			onlyFiles: [0, 1],
		});
		expect(repo.fileStates.get(HASH)?.goneFiles).toEqual([]);
	});

	test("reopen tries the add once more: the torrent is out of rqbit by then", async () => {
		const { client, engine } = setup([torrent(HASH, ["E01.mkv", "E02.mkv"])]);
		const add = client.add.bind(client);
		let failures = 1;
		client.add = async (body, opts) => {
			if (!opts.listOnly && failures-- > 0) {
				throw new EngineRequestError(500, "busy");
			}
			return add(body, opts);
		};

		await engine.reopen(HASH);

		expect(client.addCalls.at(-1)?.opts.onlyFiles).toEqual([0, 1]);
	});

	test("replace by the very same torrent deletes nothing", async () => {
		const same = torrent(HASH, ["E01.mkv"]);
		const { engine, unlinked } = setup([same], same);

		await engine.replace(HASH, { source, topicId: "rutracker:1" });

		expect(unlinked).toEqual([]);
	});

	test("replace keeps the old files when the new version cannot be added", async () => {
		const { client, engine, unlinked } = setup(
			[torrent(HASH, ["old.mkv"])],
			torrent(NEXT, ["new.mkv"]),
		);
		client.add = async (_body, opts) => {
			if (opts.listOnly) return torrent(NEXT, ["new.mkv"]);
			throw new EngineRequestError(500, "disk");
		};

		await expect(
			engine.replace(HASH, { source, topicId: "rutracker:1" }),
		).rejects.toThrow("disk");

		expect(unlinked).toEqual([]);
	});
});
