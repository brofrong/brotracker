import { topicUrlFromId } from "@brotracker/rutracker-ts/tracker/topic-url";

import {
	type DownloadsConfig,
	type FolderPreset,
	presetForKind,
	presetPath,
	resolveManualOutputFolder,
	resolveOutputFolder,
} from "../settings/downloads-config";
import { logger } from "../utils/logger";
import { trackersFromTorrent } from "./bencode";
import { mibpsToBytes } from "./engine-state";
import {
	EMPTY_FILE_STATE,
	type EngineTorrentRepository,
} from "./engine-torrent.repository";
import type {
	AddTorrentInput,
	Engine,
	LiveTorrent,
	ManualAddInput,
	SpeedLimits,
	TorrentFiles,
	TorrentPreview,
	TorrentSource,
	TransferStats,
} from "./engine.types";
import {
	EngineRequestError,
	EngineUnavailableError,
	TorrentExistsError,
} from "./engine.types";
import { isPadFile, isPlayable, isSample } from "./file-kinds";
import { toLiveTorrent } from "./live-torrent";
import { createOrphanSweeper } from "./orphan-sweeper";
import type { RqbitClient } from "./rqbit.client";
import type { RqbitStats, RqbitTorrentDetails } from "./rqbit.types";
import type { EngineStatus } from "./supervisor";
import {
	deleteFiles,
	type FileSystem,
	foldersOverlap,
	torrentFilePath,
	torrentFilePaths,
} from "./torrent-files";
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
	fs: FileSystem;
	now: () => number;
};

/** rqbit answers `start` on a running torrent with 400 "torrent is already live"; the goal (running) is met. */
function isAlreadyLiveError(error: unknown): boolean {
	return (
		error instanceof EngineRequestError &&
		error.status === 400 &&
		error.message.includes("already live")
	);
}

function sourceBody(source: TorrentSource): Uint8Array | string {
	return source.kind === "bytes" ? source.bytes : source.uri;
}

function topicPageUrl(topicId: string | null): string | null {
	if (topicId === null) {
		return null;
	}
	try {
		return topicUrlFromId(topicId);
	} catch {
		return null;
	}
}

function requirePreset(
	config: DownloadsConfig,
	presetId: string,
): FolderPreset {
	const preset = config.presets.find((p) => p.id === presetId);
	if (!preset) {
		throw new RangeError(`unknown preset: ${presetId}`);
	}
	return preset;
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

	/**
	 * Hashes currently mid-`addTorrent`: the meta row has been written (or is about to be) but the
	 * torrent may not appear in `client.listTorrents()` yet (e.g. a magnet still resolving metadata,
	 * which can take minutes). Excluded from the orphan sweeper's `knownHashes` so a slow add never
	 * gets its own meta row swept out from under it.
	 */
	const inFlightAddHashes = new Set<string>();

	/** Serializes a unit of work against the shared mutex below; each call waits for the previous one. */
	let mutexQueue: Promise<unknown> = Promise.resolve();
	function withMutex<T>(fn: () => Promise<T>): Promise<T> {
		const result = mutexQueue.then(fn, fn);
		mutexQueue = result.then(
			() => undefined,
			() => undefined,
		);
		return result;
	}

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
		const infoHash = details.info_hash.toLowerCase();
		const present = await deps.client.listTorrents();
		const files = details.files ?? [];
		const isMultiFile =
			files.length > 1 || (files[0]?.components.length ?? 0) > 1;
		const totalBytes = files.reduce((sum, file) => sum + file.length, 0);

		return {
			infoHash,
			name: details.name ?? details.info_hash,
			isMultiFile,
			totalBytes,
			files: files.flatMap((file, index) =>
				isPadFile(file)
					? []
					: [
							{
								index,
								path: file.components,
								length: file.length,
								playable: isPlayable(file.components),
								isSample: isSample(file.components, file.length),
							},
						],
			),
			alreadyAdded: present.some(
				(torrent) => torrent.info_hash.toLowerCase() === infoHash,
			),
		};
	}

	/** The shared add path: meta row first, rolled back if rqbit refuses, then an optional pause. */
	async function addWithMeta(
		hash: string,
		request: {
			source: TorrentSource;
			outputFolder: string;
			folderPresetId: string | null;
			topicId: string | null;
			onlyFiles?: number[];
			paused?: boolean;
		},
	): Promise<{ infoHash: string }> {
		inFlightAddHashes.add(hash);
		try {
			// Read any pre-existing row before overwriting it: a re-add (e.g. a watch re-queuing
			// the same hash) must not wipe a real topicId/folderPresetId link just because this
			// particular add didn't specify one.
			const existing = await deps.repo.getMeta(hash);
			const topicId = request.topicId ?? existing?.topicId ?? null;
			const resolvedFolderPresetId =
				request.folderPresetId ?? existing?.folderPresetId ?? null;

			await deps.repo.upsertMeta(hash, {
				topicId,
				folderPresetId: resolvedFolderPresetId,
			});

			try {
				await deps.client.add(sourceBody(request.source), {
					outputFolder: request.outputFolder,
					onlyFiles: request.onlyFiles,
				});
			} catch (error) {
				// Only a failed client.add means the torrent never actually got added: restore
				// whatever row existed before this call (or delete it if there was none), rather
				// than unconditionally deleting, which would wipe a real pre-existing link.
				if (existing) {
					await deps.repo.upsertMeta(hash, {
						topicId: existing.topicId,
						folderPresetId: existing.folderPresetId,
						...(existing.addedAt ? { addedAt: existing.addedAt } : {}),
					});
				} else {
					await deps.repo.deleteMeta([hash]);
				}
				throw error;
			}

			if (request.paused) {
				// Caveat: rqbit's initial hash check stays frozen while the torrent is paused (it
				// sits in `initializing` until resumed), so never pause right after add and then
				// wait for the check to finish.
				// The torrent is now added to rqbit with a correct meta row; a pause failure here
				// must not undo either of those, so it's outside the add's try/catch above.
				await deps.client.pause(hash);
			}

			return { infoHash: hash };
		} finally {
			inFlightAddHashes.delete(hash);
		}
	}

	/**
	 * Files of every torrent that may share the folder with this one. Any torrent
	 * that cannot be read fails the call: a guess here would delete someone's files.
	 */
	async function filesOfOthers(
		details: RqbitTorrentDetails,
		opts: { includeSelf?: boolean } = {},
	): Promise<Set<string>> {
		const self = details.info_hash.toLowerCase();
		const neighbours = (await deps.client.listTorrents()).filter(
			(other) =>
				(opts.includeSelf || other.info_hash.toLowerCase() !== self) &&
				foldersOverlap(other.output_folder, details.output_folder),
		);
		const all = await Promise.all(
			neighbours.map((other) => deps.client.details(other.info_hash)),
		);
		return new Set(
			all.flatMap((other) => {
				if (!other.files) {
					throw new Error(`rqbit did not list the files of ${other.info_hash}`);
				}
				return torrentFilePaths(other);
			}),
		);
	}

	async function deleteUnlessTaken(
		folder: string,
		files: string[],
		taken: Set<string>,
	): Promise<void> {
		const errors = await deleteFiles(
			deps.fs,
			folder,
			files.filter((file) => !taken.has(file)),
		);
		for (const err of errors) {
			logger.warn({ err }, "engine: could not delete a torrent file");
		}
	}

	/** See `Engine.reopen`; `onlyFiles` is the selection the torrent comes back with. */
	async function reopenWith(
		details: RqbitTorrentDetails,
		onlyFiles: number[],
	): Promise<void> {
		const hash = details.info_hash.toLowerCase();
		const source: TorrentSource = {
			kind: "bytes",
			bytes: await deps.client.metadata(hash),
		};
		// rqbit reads the torrent before the running one is let go.
		await deps.client.add(sourceBody(source), { listOnly: true });
		const request = {
			source,
			outputFolder: details.output_folder,
			folderPresetId: null,
			topicId: null,
			onlyFiles,
		};
		await deps.client.forget(hash);
		try {
			await addWithMeta(hash, request);
		} catch (error) {
			// The torrent is out of rqbit now, so one failed request must not lose it.
			logger.warn({ err: error, hash }, "engine: reopening failed, once more");
			await addWithMeta(hash, request);
		}
	}

	return {
		status() {
			return deps.supervisorStatus();
		},

		async listTorrentFiles() {
			ensureReady();
			const [list, metas, states] = await Promise.all([
				deps.client.listTorrents(),
				deps.repo.listMeta(),
				deps.repo.listFileStates(),
			]);
			return Promise.all(
				list.map(async (listed): Promise<TorrentFiles> => {
					const id = listed.info_hash.toLowerCase();
					const files =
						listed.files ?? (await deps.client.details(id)).files ?? [];
					const state = states.get(id) ?? EMPTY_FILE_STATE;
					return {
						id,
						name: listed.name ?? id,
						topicId: metas.get(id)?.topicId ?? null,
						folder: listed.output_folder,
						state: listed.stats?.state ?? "initializing",
						isKept: state.isKept,
						isCompleted: state.isCompleted,
						files: files.flatMap((file, index) => {
							const path = torrentFilePath(listed.output_folder, file);
							if (path === null || isPadFile(file)) return [];
							return [
								{
									index,
									path,
									length: file.length,
									included: file.included,
									isDone:
										(listed.stats?.file_progress[index] ?? -1) >= file.length,
									playable: isPlayable(file.components),
									isSample: isSample(file.components, file.length),
								},
							];
						}),
					};
				}),
			);
		},

		async excludeGoneFiles(hash, paths) {
			ensureReady();
			const details = await deps.client.details(hash);
			const gone = new Set(paths);
			const remaining = (details.files ?? []).flatMap((file, index) =>
				file.included &&
				!isPadFile(file) &&
				!gone.has(torrentFilePath(details.output_folder, file) ?? "")
					? [index]
					: [],
			);
			if (remaining.length === 0) {
				throw new RangeError("no file of the torrent remains");
			}
			const state = await deps.repo.getFileState(hash);
			await deps.client.updateOnlyFiles(hash, remaining);
			await deps.repo.saveFileState(hash, {
				goneFiles: [...new Set([...state.goneFiles, ...paths])],
				seenFiles: state.seenFiles.filter((file) => !gone.has(file)),
			});
		},

		async reopen(hash) {
			ensureReady();
			const details = await deps.client.details(hash);
			await reopenWith(
				details,
				(details.files ?? []).flatMap((file, index) =>
					file.included && !isPadFile(file) ? [index] : [],
				),
			);
		},

		async setKept(hash, isKept) {
			await deps.repo.saveFileState(hash, { isKept });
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
			const knownHashes = [...metaMap.keys()].filter(
				(hash) => !inFlightAddHashes.has(hash),
			);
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
			if ("outputFolder" in input.target) {
				outputFolder = input.target.outputFolder;
				folderPresetId = null;
			} else {
				const downloads = await deps.loadDownloads();
				const preset =
					"presetId" in input.target
						? requirePreset(downloads, input.target.presetId)
						: presetForKind(downloads, input.target.presetKind);
				outputFolder = resolveOutputFolder(deps.downloadsDir, preset, preview);
				folderPresetId = preset.id;
			}

			return addWithMeta(hash, {
				source: input.source,
				outputFolder,
				folderPresetId,
				topicId: input.topicId,
				onlyFiles: input.onlyFiles,
				paused: input.paused,
			});
		},

		async addManual(input: ManualAddInput) {
			ensureReady();
			const { onlyFiles, subfolder } = input;
			const downloads = await deps.loadDownloads();
			const preset = requirePreset(downloads, input.presetId);
			if (onlyFiles?.length === 0) {
				throw new RangeError("onlyFiles must not be empty");
			}
			// A bad subfolder is rejected before rqbit is asked anything; the torrent only
			// matters for the empty subfolder, which cannot be bad.
			resolveManualOutputFolder(deps.downloadsDir, preset, subfolder, {
				name: "",
				isMultiFile: false,
			});

			const preview = await doPreview(input.source);
			const hash = preview.infoHash;
			// `inFlightAddHashes` catches the same torrent submitted twice at once.
			if (preview.alreadyAdded || inFlightAddHashes.has(hash)) {
				throw new TorrentExistsError();
			}
			const indices = new Set(preview.files.map((file) => file.index));
			const unknown = onlyFiles?.find((index) => !indices.has(index));
			if (unknown !== undefined) {
				throw new RangeError(`invalid file index: ${unknown}`);
			}

			return addWithMeta(hash, {
				source: input.source,
				outputFolder: resolveManualOutputFolder(
					deps.downloadsDir,
					preset,
					subfolder,
					preview,
				),
				folderPresetId: preset.id,
				topicId: null,
				onlyFiles: onlyFiles ?? undefined,
				paused: input.paused,
			});
		},

		async freeSpaceByPreset() {
			ensureReady();
			const { presets } = await deps.loadDownloads();
			return Promise.all(
				presets.map(async (preset) => ({
					presetId: preset.id,
					freeBytes: await computeFreeSpace(
						presetPath(deps.downloadsDir, preset),
					),
				})),
			);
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
				try {
					await deps.client.start(hash);
				} catch (error) {
					if (!isAlreadyLiveError(error)) {
						throw error;
					}
				}
			}
		},

		async remove(hashes) {
			ensureReady();
			// One at a time, forgetting each: of two torrents sharing files that go
			// together, the last one takes the shared files with it.
			for (const hash of hashes) {
				const details = await deps.client.details(hash);
				const files = torrentFilePaths(details);
				const taken = await filesOfOthers(details);
				if (files.some((file) => taken.has(file))) {
					await deps.client.forget(hash);
					await deleteUnlessTaken(details.output_folder, files, taken);
				} else {
					await deps.client.deleteWithFiles(hash);
				}
				await deps.repo.deleteMeta([hash]);
			}
		},

		async replace(hash, input) {
			ensureReady();
			const old = await deps.client.details(hash);
			const { goneFiles, isKept } = await deps.repo.getFileState(hash);
			const preview = await doPreview(input.source);
			const next = preview.infoHash;
			const gone = new Set(goneFiles);
			const isGone = (file: TorrentPreview["files"][number]) =>
				gone.has(
					torrentFilePath(old.output_folder, { components: file.path }) ?? "",
				);
			const wanted = preview.files.filter((file) => !isGone(file));
			await deps.client.forget(hash);
			await deps.repo.deleteMeta([hash]);
			const added = await addWithMeta(next, {
				source: input.source,
				outputFolder: old.output_folder,
				folderPresetId: null,
				topicId: input.topicId,
				onlyFiles:
					wanted.length > 0 && wanted.length < preview.files.length
						? wanted.map((file) => file.index)
						: undefined,
			});
			if (goneFiles.length > 0 || isKept) {
				await deps.repo.saveFileState(next, { goneFiles, isKept });
			}
			// The new torrent is one of "the others" now, so what it still has is safe.
			// It is in place already: a failed cleanup must not fail the replacement.
			try {
				await deleteUnlessTaken(
					old.output_folder,
					torrentFilePaths(old),
					await filesOfOthers(old, { includeSelf: true }),
				);
			} catch (error) {
				logger.warn({ err: error, hash }, "engine: old files were not deleted");
			}
			return added;
		},

		async getTransferStats(): Promise<TransferStats> {
			ensureReady();
			// Serialized: concurrent callers (e.g. overlapping poll ticks) must never interleave the
			// read-accumulate-save sequence, or a call that reads a now-stale counters row can treat a
			// perfectly normal session value as if rqbit had restarted and add the whole session again,
			// permanently inflating the total.
			return withMutex(async () => {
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
			});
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
			// This is the supervisor's onReady hook: it runs exactly once per (re)start, right as
			// status flips to ready. A restart (process dies, backs off, respawns) can happen entirely
			// between two polls, so no call ever observes `state !== "ready"` and ensureReady()'s
			// lazy reset never fires. Unconditionally stamping readySinceMs here — and clearing the
			// sweeper's absence counts, which were tracking torrents against the previous process's
			// list — means the 5-minute orphan-sweep guard always measures from the real (re)start,
			// not a stale one, so rqbit's empty/partial list right after respawning can't cause every
			// engine_torrent row (and its topic link) to be swept.
			readySinceMs = deps.now();
			sweeper.reset();
			const config = await deps.loadDownloads();
			await deps.client.setLimits({
				download_bps: config.limits.downloadBps,
				upload_bps: config.limits.uploadBps,
			});
		},

		async torrentDetail(hash) {
			ensureReady();
			let fetched;
			try {
				fetched = await Promise.all([
					deps.client.details(hash),
					deps.client.statsV1(hash),
					deps.repo.getMeta(hash),
				]);
			} catch (error) {
				if (error instanceof EngineRequestError && error.status === 404) {
					return null;
				}
				throw error;
			}
			const [details, stats, meta] = fetched;

			const files = (details.files ?? []).flatMap((file, index) =>
				isPadFile(file)
					? []
					: [
							{
								index,
								path: file.components,
								length: file.length,
								included: file.included,
								progressBytes: stats.file_progress[index] ?? 0,
								playable: isPlayable(file.components),
								isSample: isSample(file.components, file.length),
							},
						],
			);

			return {
				id: details.info_hash.toLowerCase(),
				name: details.name ?? details.info_hash,
				savePath: details.output_folder,
				folderPresetId: meta?.folderPresetId ?? null,
				totalBytes: stats.total_bytes,
				progressBytes: stats.progress_bytes,
				uploadedBytes: stats.uploaded_bytes,
				addedAt: meta?.addedAt ?? null,
				completedAt: meta?.completedAt ?? null,
				topicId: meta?.topicId ?? null,
				topicUrl: topicPageUrl(meta?.topicId ?? null),
				files,
			};
		},

		async setFiles(hash, onlyFiles) {
			ensureReady();
			if (onlyFiles.length === 0) {
				throw new RangeError("onlyFiles must not be empty");
			}
			const details = await deps.client.details(hash);
			const chosen = new Set<string | null>();
			for (const index of onlyFiles) {
				const file = details.files?.[index];
				if (!file || isPadFile(file)) {
					throw new RangeError(`invalid file index: ${index}`);
				}
				chosen.add(torrentFilePath(details.output_folder, file));
			}
			const { goneFiles } = await deps.repo.getFileState(hash);
			const stillGone = goneFiles.filter((file) => !chosen.has(file));
			if (stillGone.length === goneFiles.length) {
				await deps.client.updateOnlyFiles(hash, onlyFiles);
				return;
			}
			// A deleted file is wanted again: rqbit would write into the deleted one it has open.
			await deps.repo.saveFileState(hash, { goneFiles: stillGone });
			await reopenWith(details, onlyFiles);
		},

		async peers(hash) {
			ensureReady();
			try {
				const { peers } = await deps.client.peerStats(hash);
				return Object.entries(peers).map(([address, peer]) => ({
					address,
					client: peer.client_name ?? null,
					connKind: peer.conn_kind ?? null,
					downloadedBytes: peer.counters.fetched_bytes,
					uploadedBytes: peer.counters.uploaded_bytes,
				}));
			} catch (error) {
				// rqbit answers 412 "torrent is not live": a paused torrent simply has no peers.
				if (error instanceof EngineRequestError && error.status === 412) {
					return [];
				}
				throw error;
			}
		},

		async trackers(hash) {
			ensureReady();
			return trackersFromTorrent(await deps.client.metadata(hash));
		},

		async openStream(hash, fileIdx, init) {
			ensureReady();
			return deps.client.stream(hash, fileIdx, init);
		},
	};
}
