import {
	type DownloadsConfig,
	presetForKind,
	resolveOutputFolder,
} from "../settings/downloads-config";
import { mibpsToBytes } from "./engine-state";
import type { EngineTorrentRepository } from "./engine-torrent.repository";
import type {
	AddTorrentInput,
	Engine,
	LiveTorrent,
	SpeedLimits,
	TorrentPreview,
	TorrentSource,
	TransferStats,
} from "./engine.types";
import { EngineUnavailableError } from "./engine.types";
import { toLiveTorrent } from "./live-torrent";
import { createOrphanSweeper } from "./orphan-sweeper";
import type { RqbitClient } from "./rqbit.client";
import type { RqbitStats } from "./rqbit.types";
import type { EngineStatus } from "./supervisor";
import { accumulateCounters, type CounterState } from "./transfer-counters";

/** Orphan sweep thresholds: 3 consecutive absent lists, and only once the engine has been ready for 5 minutes. */
const ORPHAN_MIN_ABSENT_LISTS = 3;
const ORPHAN_MIN_READY_AGE_MS = 300_000;

export type EngineDeps = {
	client: RqbitClient;
	repo: EngineTorrentRepository;
	supervisorStatus: () => EngineStatus;
	loadDownloads: () => Promise<DownloadsConfig>;
	saveDownloads: (config: DownloadsConfig) => Promise<void>;
	downloadsDir: string;
	statfs: (dir: string) => Promise<{ bavail: number; bsize: number }>;
	now: () => number;
};

function sourceBody(source: TorrentSource): Uint8Array | string {
	return source.kind === "bytes" ? source.bytes : source.uri;
}

export function createEngine(deps: EngineDeps): Engine {
	const sweeper = createOrphanSweeper({
		minAbsentLists: ORPHAN_MIN_ABSENT_LISTS,
		minReadyAgeMs: ORPHAN_MIN_READY_AGE_MS,
	});

	/** Tracks, per hash, the first `now()` at which a live torrent's download speed was seen at 0. */
	const zeroSpeedSinceByHash = new Map<string, number>();

	/** `now()` the first time a call saw the engine `ready` after a non-ready state; reset whenever it isn't. */
	let readySinceMs: number | null = null;

	function ensureReady(): number {
		const status = deps.supervisorStatus();
		if (status.state !== "ready") {
			readySinceMs = null;
			throw new EngineUnavailableError(status.error ?? undefined);
		}
		if (readySinceMs === null) {
			readySinceMs = deps.now();
		}
		return readySinceMs;
	}

	function trackZeroSpeed(
		hash: string,
		stats: RqbitStats | undefined,
		nowMs: number,
	): number | null {
		const isLiveZero =
			stats?.state === "live" && (stats.live?.download_speed.mbps ?? 0) === 0;
		if (!isLiveZero) {
			zeroSpeedSinceByHash.delete(hash);
			return null;
		}
		const existing = zeroSpeedSinceByHash.get(hash);
		if (existing != null) {
			return existing;
		}
		zeroSpeedSinceByHash.set(hash, nowMs);
		return nowMs;
	}

	async function computeFreeSpace(dir: string): Promise<number | null> {
		try {
			const { bavail, bsize } = await deps.statfs(dir);
			return bavail * bsize;
		} catch {
			return null;
		}
	}

	async function doPreview(source: TorrentSource): Promise<TorrentPreview> {
		const details = await deps.client.add(sourceBody(source), {
			listOnly: true,
		});
		const files = details.files ?? [];
		const isMultiFile =
			files.length > 1 || (files[0]?.components.length ?? 0) > 1;
		const totalBytes = files.reduce((sum, file) => sum + file.length, 0);

		return {
			infoHash: details.info_hash.toLowerCase(),
			name: details.name ?? details.info_hash,
			isMultiFile,
			totalBytes,
			files: files.map((file, index) => ({
				index,
				path: file.components,
				length: file.length,
			})),
		};
	}

	return {
		status() {
			return deps.supervisorStatus();
		},

		async listTorrents() {
			const readyAt = ensureReady();
			const nowMs = deps.now();

			const [clientList, metaMap] = await Promise.all([
				deps.client.listTorrents(),
				deps.repo.listMeta(),
			]);

			const result: LiveTorrent[] = [];
			for (const details of clientList) {
				const hash = details.info_hash.toLowerCase();
				const meta = metaMap.get(hash) ?? null;
				const zeroSince = trackZeroSpeed(hash, details.stats, nowMs);

				if (meta && details.stats?.finished && meta.completedAt === null) {
					await deps.repo.markCompleted(hash, new Date(nowMs));
				}

				result.push(
					toLiveTorrent(details, meta, { nowMs, zeroSpeedSinceMs: zeroSince }),
				);
			}

			const presentHashes = new Set(
				clientList.map((details) => details.info_hash.toLowerCase()),
			);
			const knownHashes = [...metaMap.keys()];
			const orphans = sweeper.observe(
				presentHashes,
				knownHashes,
				readyAt,
				nowMs,
			);
			if (orphans.length > 0) {
				await deps.repo.deleteMeta(orphans);
				for (const hash of orphans) {
					zeroSpeedSinceByHash.delete(hash);
				}
			}

			return result;
		},

		async previewTorrent(source) {
			ensureReady();
			return doPreview(source);
		},

		async addTorrent(input: AddTorrentInput) {
			ensureReady();
			const preview = await doPreview(input.source);
			const hash = preview.infoHash;

			let outputFolder: string;
			let folderPresetId: string | null;
			if ("presetKind" in input.target) {
				const downloads = await deps.loadDownloads();
				const preset = presetForKind(downloads, input.target.presetKind);
				outputFolder = resolveOutputFolder(deps.downloadsDir, preset, preview);
				folderPresetId = preset.id;
			} else {
				outputFolder = input.target.outputFolder;
				folderPresetId = null;
			}

			await deps.repo.upsertMeta(hash, {
				topicId: input.topicId,
				folderPresetId,
				...(input.addedAt ? { addedAt: input.addedAt } : {}),
			});

			try {
				await deps.client.add(sourceBody(input.source), {
					outputFolder,
					onlyFiles: input.onlyFiles,
				});
				if (input.paused) {
					await deps.client.pause(hash);
				}
			} catch (error) {
				await deps.repo.deleteMeta([hash]);
				throw error;
			}

			return { infoHash: hash };
		},

		async pause(hashes) {
			ensureReady();
			const targets =
				hashes === "all"
					? (await deps.client.listTorrents()).map((t) => t.info_hash)
					: hashes;
			for (const hash of targets) {
				await deps.client.pause(hash);
			}
		},

		async resume(hashes) {
			ensureReady();
			const targets =
				hashes === "all"
					? (await deps.client.listTorrents()).map((t) => t.info_hash)
					: hashes;
			for (const hash of targets) {
				await deps.client.start(hash);
			}
		},

		async remove(hashes, opts) {
			ensureReady();
			for (const hash of hashes) {
				if (opts.deleteFiles) {
					await deps.client.deleteWithFiles(hash);
				} else {
					await deps.client.forget(hash);
				}
			}
			await deps.repo.deleteMeta(hashes);
		},

		async torrentStats(hash) {
			ensureReady();
			const target = hash.toLowerCase();
			const list = await deps.client.listTorrents();
			const details = list.find((t) => t.info_hash.toLowerCase() === target);
			if (!details?.stats) {
				return null;
			}
			return {
				state: details.stats.state,
				progressBytes: details.stats.progress_bytes,
				totalBytes: details.stats.total_bytes,
				finished: details.stats.finished,
			};
		},

		async getTransferStats(): Promise<TransferStats> {
			ensureReady();
			const session = await deps.client.sessionStats();

			let base: CounterState;
			const prevCounters = await deps.repo.loadCounters();
			if (prevCounters) {
				base = prevCounters;
			} else {
				const snapshot = await deps.repo.latestTransferSnapshot();
				base = {
					totalDownloaded: snapshot?.downloadedBytes ?? 0,
					totalUploaded: snapshot?.uploadedBytes ?? 0,
					lastSessionDownloaded: 0,
					lastSessionUploaded: 0,
				};
			}

			const next = accumulateCounters(base, {
				downloaded: session.counters.fetched_bytes,
				uploaded: session.counters.uploaded_bytes,
			});
			await deps.repo.saveCounters(next);

			const freeSpaceBytes = await computeFreeSpace(deps.downloadsDir);

			return {
				downloadedBytes: next.totalDownloaded,
				uploadedBytes: next.totalUploaded,
				downloadSpeed: mibpsToBytes(session.download_speed.mbps),
				uploadSpeed: mibpsToBytes(session.upload_speed.mbps),
				freeSpaceBytes,
			};
		},

		async getFreeSpace(dir) {
			ensureReady();
			return computeFreeSpace(dir ?? deps.downloadsDir);
		},

		async getLimits(): Promise<SpeedLimits> {
			ensureReady();
			const limits = await deps.client.getLimits();
			return { downloadBps: limits.download_bps, uploadBps: limits.upload_bps };
		},

		async setLimits(l) {
			ensureReady();
			const config = await deps.loadDownloads();
			await deps.saveDownloads({
				...config,
				limits: { downloadBps: l.downloadBps, uploadBps: l.uploadBps },
			});
			await deps.client.setLimits({
				download_bps: l.downloadBps,
				upload_bps: l.uploadBps,
			});
		},

		async applySavedLimits() {
			ensureReady();
			const config = await deps.loadDownloads();
			await deps.client.setLimits({
				download_bps: config.limits.downloadBps,
				upload_bps: config.limits.uploadBps,
			});
		},
	};
}
