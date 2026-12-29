import path from "node:path";

import type { TorrentFileState } from "./engine-torrent.repository";
import type { TorrentFiles } from "./engine.types";
import { isInside } from "./torrent-files";

/** Consecutive checks a file must be absent in: a file being moved or rewritten is not deleted. */
const MIN_ABSENT_CHECKS = 2;
/** With this many torrents or fewer hit at once, no share of the library looks like a lost disk. */
const FEW_TORRENTS = 3;

export type DiskSyncDeps = {
	root: string;
	isEnabled: () => Promise<boolean>;
	listTorrentFiles: () => Promise<TorrentFiles[]>;
	listFileStates: () => Promise<Map<string, TorrentFileState>>;
	saveSeenFiles: (hash: string, seenFiles: string[]) => Promise<void>;
	/** The torrent, its remaining files and its series watch. */
	removeTorrent: (torrent: TorrentFiles) => Promise<void>;
	excludeGoneFiles: (hash: string, paths: string[]) => Promise<void>;
	reopen: (hash: string) => Promise<void>;
	/** Re-checking hashes keeps the disk busy, so it waits for the night. */
	isQuietHour: () => boolean;
	fs: {
		/** Bytes a file really takes on disk; `null` only when there is no such file. */
		allocatedBytes: (file: string) => Promise<number | null>;
		/** `null` when there is no such folder. */
		isEmptyDir: (dir: string) => Promise<boolean | null>;
		unlink: (file: string) => Promise<void>;
	};
	log: {
		info: (o: object, m: string) => void;
		warn: (o: object, m: string) => void;
	};
};

/**
 * Follows deletions made outside brotracker (in Plex, Jellyfin, a file manager): a torrent
 * whose files are gone goes too, a partly deleted one keeps the rest and never downloads the
 * deleted files again. Left alone, rqbit would hold their space and, after a restart, create
 * the files anew and download them.
 */
export function createDiskSync(deps: DiskSyncDeps) {
	const absentChecks = new Map<string, number>();
	/** Files rqbit has created anew by the time it is up, so the disk no longer tells. */
	const absentAtStart = new Set<string>();
	const toReopen = new Set<string>();
	/** What has been warned about: the check runs every minute. */
	const warned = new Set<string>();

	function warnOnce(key: string, details: object, message: string): void {
		if (warned.has(key)) return;
		warned.add(key);
		deps.log.warn(details, message);
	}

	/**
	 * Whether the torrent's folder still belongs to a mounted disk: it, or a folder above it
	 * but below the root, has something in it. An unmounted disk leaves an empty folder.
	 */
	async function isFolderReachable(folder: string): Promise<boolean> {
		const root = path.resolve(deps.root);
		let dir = path.resolve(folder);
		if (dir === root) {
			return (await deps.fs.isEmptyDir(root)) === false;
		}
		while (isInside(root, dir)) {
			if ((await deps.fs.isEmptyDir(dir)) === false) return true;
			dir = path.dirname(dir);
		}
		return false;
	}

	/** Empty files rqbit makes for the ones it no longer downloads: Plex would list them. */
	async function removeLeftovers(
		torrent: TorrentFiles,
		goneFiles: string[],
	): Promise<void> {
		const gone = new Set(goneFiles);
		for (const file of torrent.files) {
			if (file.included || !gone.has(file.path)) continue;
			const allocated = await deps.fs.allocatedBytes(file.path);
			// A neighbour's piece may have put a few megabytes in; a whole file was put back by hand.
			if (allocated !== null && allocated < file.length / 2) {
				await deps.fs.unlink(file.path);
			}
		}
	}

	async function findMissing(
		torrent: TorrentFiles,
		seenFiles: string[],
	): Promise<TorrentFiles["files"]> {
		const seen = new Set(seenFiles);
		const missing: TorrentFiles["files"] = [];
		for (const file of torrent.files) {
			if (!file.included || !seen.has(file.path)) continue;
			if (
				absentAtStart.has(file.path) ||
				(await deps.fs.allocatedBytes(file.path)) === null
			) {
				absentChecks.set(file.path, (absentChecks.get(file.path) ?? 0) + 1);
				missing.push(file);
			} else {
				absentChecks.delete(file.path);
			}
		}
		return missing;
	}

	async function rememberDone(
		torrent: TorrentFiles,
		seenFiles: string[],
	): Promise<void> {
		const seen = new Set(seenFiles);
		const added: string[] = [];
		for (const file of torrent.files) {
			if (
				file.included &&
				file.isDone &&
				!seen.has(file.path) &&
				(await deps.fs.allocatedBytes(file.path)) !== null
			) {
				added.push(file.path);
			}
		}
		if (added.length > 0) {
			await deps.saveSeenFiles(torrent.id, [...seenFiles, ...added]);
		}
	}

	async function follow(
		torrent: TorrentFiles,
		missing: TorrentFiles["files"],
	): Promise<void> {
		const isConfirmed = missing.every(
			({ path: file }) =>
				absentAtStart.has(file) ||
				(absentChecks.get(file) ?? 0) >= MIN_ABSENT_CHECKS,
		);
		if (!isConfirmed) return;
		if (!(await isFolderReachable(torrent.folder))) {
			warnOnce(
				torrent.id,
				{ hash: torrent.id, folder: torrent.folder },
				"disk sync: folder looks unmounted, its torrent is left alone",
			);
			return;
		}

		const gone = new Set(missing.map((file) => file.path));
		const included = torrent.files.filter((file) => file.included);
		const videos = included.filter((file) => file.playable && !file.isSample);
		const remaining = (videos.length > 0 ? videos : included).filter(
			(file) => !gone.has(file.path),
		);
		if (remaining.length === 0) {
			await deps.removeTorrent(torrent);
			deps.log.info(
				{ hash: torrent.id, name: torrent.name },
				"disk sync: files were deleted, torrent removed",
			);
		} else {
			await deps.excludeGoneFiles(torrent.id, [...gone]);
			toReopen.add(torrent.id);
			deps.log.info(
				{ hash: torrent.id, name: torrent.name, files: gone.size },
				"disk sync: deleted files will not be downloaded again",
			);
		}
		for (const file of gone) {
			absentChecks.delete(file);
			absentAtStart.delete(file);
		}
	}

	/** One torrent failing must not hold up the others. */
	async function guarded(
		hash: string,
		run: () => Promise<void>,
	): Promise<void> {
		try {
			await run();
		} catch (error) {
			deps.log.warn({ err: error, hash }, "disk sync: torrent skipped");
		}
	}

	return {
		/** Has to finish before rqbit starts. */
		async beforeEngineStart(): Promise<void> {
			absentAtStart.clear();
			absentChecks.clear();
			toReopen.clear();
			if (!(await deps.isEnabled())) return;
			for (const { seenFiles } of (await deps.listFileStates()).values()) {
				for (const file of seenFiles) {
					if ((await deps.fs.allocatedBytes(file)) === null) {
						absentAtStart.add(file);
					}
				}
			}
		},

		async tick(): Promise<void> {
			if (!(await deps.isEnabled())) {
				absentChecks.clear();
				absentAtStart.clear();
				return;
			}
			const [torrents, states] = await Promise.all([
				deps.listTorrentFiles(),
				deps.listFileStates(),
			]);

			const hit: Array<{
				torrent: TorrentFiles;
				missing: TorrentFiles["files"];
			}> = [];
			for (const torrent of torrents) {
				const state = states.get(torrent.id);
				const seenFiles = state?.seenFiles ?? [];
				const missing = await findMissing(torrent, seenFiles);
				if (missing.length > 0) hit.push({ torrent, missing });
				if (torrent.state === "initializing") continue;
				await guarded(torrent.id, async () => {
					await rememberDone(torrent, seenFiles);
					await removeLeftovers(torrent, state?.goneFiles ?? []);
				});
			}

			if (hit.length > Math.max(FEW_TORRENTS, torrents.length / 2)) {
				warnOnce(
					"too-many",
					{ hit: hit.length, torrents: torrents.length },
					"disk sync: too many torrents lost files at once, nothing is done",
				);
				return;
			}
			warned.delete("too-many");
			for (const { torrent, missing } of hit) {
				await guarded(torrent.id, () => follow(torrent, missing));
			}

			if (!deps.isQuietHour()) return;
			for (const torrent of torrents) {
				if (torrent.state !== "live" || !toReopen.has(torrent.id)) continue;
				toReopen.delete(torrent.id);
				await guarded(torrent.id, () => deps.reopen(torrent.id));
			}
		},
	};
}

export type DiskSync = ReturnType<typeof createDiskSync>;
