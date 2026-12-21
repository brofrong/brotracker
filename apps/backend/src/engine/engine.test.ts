import { describe, expect, test } from "bun:test";

import {
	DEFAULT_DOWNLOADS_CONFIG,
	type DownloadsConfig,
} from "../settings/downloads-config";
import { createEngine, type EngineDeps } from "./engine";
import type { EngineTorrentMeta } from "./engine-torrent.repository";
import { EngineUnavailableError } from "./engine.types";
import type { AddTorrentOptions, RqbitClient } from "./rqbit.client";
import type {
	RqbitLimits,
	RqbitSessionStats,
	RqbitTorrentDetails,
} from "./rqbit.types";
import type { CounterState } from "./transfer-counters";

const HASH = "aa".repeat(20);
const TB = 1_000_000_000_000;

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
