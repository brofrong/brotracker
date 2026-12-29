import type { RqbitClient } from "./rqbit.client";
import { torrentFilePath } from "./torrent-files";

type FileInfo = { size: number; modifiedMs: number };

export type FileDatesDeps = {
	client: Pick<RqbitClient, "listTorrents" | "details">;
	/** Every file below the downloads folder. */
	listFiles: () => AsyncIterable<string>;
	/** `null` when there is no such file. */
	stat: (file: string) => Promise<FileInfo | null>;
	setModified: (file: string, seconds: number) => Promise<void>;
	log: {
		info: (o: object, m: string) => void;
		warn: (o: object, m: string) => void;
	};
};

/**
 * Keeps the modification dates of downloaded files over a restart of rqbit. At the end of its
 * initial check rqbit 9.1.0 sets the length of every file, even an unchanged one, and that makes
 * the file look modified now: Plex and Jellyfin then analyze the whole library again, on the same
 * disk the check reads from.
 */
export function createFileDates(deps: FileDatesDeps) {
	const saved = new Map<string, FileInfo>();
	/** Torrents whose files are back to their dates. */
	const restored = new Set<string>();
	let isPending = false;

	async function restoreFile(file: string): Promise<boolean> {
		const before = saved.get(file);
		if (!before) return false;
		const now = await deps.stat(file);
		// Whole seconds: finer dates do not survive a round trip and would differ every time.
		const seconds = Math.floor(before.modifiedMs / 1000);
		if (
			!now ||
			now.size !== before.size ||
			Math.floor(now.modifiedMs / 1000) === seconds
		) {
			return false;
		}
		await deps.setModified(file, seconds);
		return true;
	}

	return {
		/** Has to finish before rqbit starts. Never fails: without the dates rqbit works as well. */
		async save(): Promise<void> {
			saved.clear();
			restored.clear();
			try {
				for await (const file of deps.listFiles()) {
					const info = await deps.stat(file);
					if (info) saved.set(file, info);
				}
			} catch (err) {
				deps.log.warn({ err }, "file dates: not all of them are saved");
			}
			isPending = saved.size > 0;
		},

		/** Restores the dates of the torrents rqbit has finished checking since the last call. */
		async restore(): Promise<void> {
			if (!isPending) return;
			const torrents = await deps.client.listTorrents();
			let isChecking = false;
			for (const {
				info_hash: hash,
				output_folder: folder,
				stats,
			} of torrents) {
				if (restored.has(hash)) continue;
				if (!stats || stats.state === "initializing") {
					isChecking = true;
					continue;
				}
				restored.add(hash);
				let count = 0;
				try {
					const { files } = await deps.client.details(hash);
					for (const [index, file] of (files ?? []).entries()) {
						const path = torrentFilePath(folder, file);
						// A file still being downloaded has really been modified.
						const isDone = (stats.file_progress[index] ?? -1) >= file.length;
						if (path !== null && isDone && (await restoreFile(path))) {
							count += 1;
						}
					}
				} catch (err) {
					deps.log.warn({ err, hash }, "file dates: torrent skipped");
				}
				if (count > 0) {
					deps.log.info({ hash, files: count }, "file dates: restored");
				}
			}
			isPending = isChecking;
		},
	};
}

export type FileDates = ReturnType<typeof createFileDates>;
