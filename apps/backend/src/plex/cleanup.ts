import type { TorrentFiles } from "../engine/engine.types";
import type { CleanupMode, PlexOptions } from "../settings/plex-config";
import { type CleanupItem, planCleanup } from "./cleanup-plan";
import type { PlexPlayback, PlexServer } from "./plex.types";

/** As everywhere in the app, so that the threshold and the free space compare. */
const GB = 1024 ** 3;

export type CleanupDeps = {
	root: string;
	loadOptions: () => Promise<PlexOptions["cleanup"]>;
	/** Throws `PlexError` when Plex is not connected. */
	getServer: () => Promise<PlexServer>;
	listTorrentFiles: () => Promise<TorrentFiles[]>;
	listTrackedHashes: (torrents: TorrentFiles[]) => Promise<Set<string>>;
	listPlayback: () => Promise<PlexPlayback[]>;
	getFreeBytes: () => Promise<number | null>;
	removeTorrent: (torrent: TorrentFiles) => Promise<void>;
	now: () => number;
};

export type CleanupOverview = {
	mode: CleanupMode;
	items: Array<CleanupItem & { isReady: boolean }>;
	freeBytes: number | null;
	minFreeBytes: number;
};

export type CleanupRun = { removed: number; bytes: number };

/** Frees the disk from what everybody has already watched. */
export function createCleanup(deps: CleanupDeps) {
	async function survey() {
		const [options, server, torrents, playback] = await Promise.all([
			deps.loadOptions(),
			deps.getServer(),
			deps.listTorrentFiles(),
			deps.listPlayback(),
		]);
		const [items, views, playing, trackedHashes] = await Promise.all([
			server.listItems(),
			server.listViews(),
			server.listPlaying(),
			deps.listTrackedHashes(torrents),
		]);
		const now = deps.now();
		return {
			options,
			now,
			torrents: new Map(torrents.map((torrent) => [torrent.id, torrent])),
			plan: planCleanup({
				root: deps.root,
				torrents,
				trackedHashes,
				items,
				views,
				playback: [
					...playback,
					...playing.map((entry) => ({ ...entry, lastSeenAt: now })),
				],
				afterDays: options.afterDays,
			}),
		};
	}

	const isReady = (item: CleanupItem, now: number) =>
		!item.isKept && item.availableAt <= now;

	return {
		async overview(): Promise<CleanupOverview> {
			const [{ options, now, plan }, freeBytes] = await Promise.all([
				survey(),
				deps.getFreeBytes(),
			]);
			return {
				mode: options.mode,
				items: plan.map((item) => ({ ...item, isReady: isReady(item, now) })),
				freeBytes,
				minFreeBytes: options.minFreeGb * GB,
			};
		},

		/** The person's own choice from the list: no waiting for the term. */
		async remove(hashes: string[]): Promise<CleanupRun> {
			const { plan, torrents } = await survey();
			const chosen = new Set(hashes);
			const run: CleanupRun = { removed: 0, bytes: 0 };
			for (const item of plan) {
				const torrent = torrents.get(item.hash);
				if (!torrent || !chosen.has(item.hash)) continue;
				await deps.removeTorrent(torrent);
				run.removed += 1;
				run.bytes += item.bytes;
			}
			return run;
		},

		/** Deletes ready items, the longest untouched first, until enough space is free. */
		async runAuto(
			log: (level: "info" | "warn", message: string) => void | Promise<void>,
		): Promise<CleanupRun> {
			const run: CleanupRun = { removed: 0, bytes: 0 };
			const options = await deps.loadOptions();
			if (options.mode !== "auto") {
				await log("info", "Автоматическая уборка выключена");
				return run;
			}
			const freeBytes = await deps.getFreeBytes();
			if (freeBytes === null) {
				await log("warn", "Свободное место неизвестно, ничего не удаляем");
				return run;
			}
			const needed = options.minFreeGb * GB - freeBytes;
			if (needed <= 0) {
				await log("info", `Свободно ${toGb(freeBytes)} ГБ, места достаточно`);
				return run;
			}
			const { plan, now, torrents } = await survey();
			for (const item of plan) {
				// Counted by size: the disk may report the freed space with a delay.
				if (run.bytes >= needed) break;
				const torrent = torrents.get(item.hash);
				if (!torrent || !isReady(item, now)) continue;
				try {
					await deps.removeTorrent(torrent);
				} catch (error) {
					await log(
						"warn",
						`Не удалось удалить «${item.name}»: ${error instanceof Error ? error.message : String(error)}`,
					);
					continue;
				}
				run.removed += 1;
				run.bytes += item.bytes;
				await log("info", `Удалено: ${item.name} (${toGb(item.bytes)} ГБ)`);
			}
			if (run.bytes < needed) {
				await log(
					"warn",
					"Просмотренного не хватило, чтобы освободить нужное место",
				);
			}
			return run;
		},
	};
}

export function toGb(bytes: number): number {
	return Math.round(bytes / GB);
}

export type Cleanup = ReturnType<typeof createCleanup>;
