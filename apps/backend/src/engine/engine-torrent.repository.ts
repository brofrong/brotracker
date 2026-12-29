import { and, desc, eq, inArray, isNull } from "drizzle-orm";

import { db } from "../db/db";
import { engineCounters } from "../db/engine/engine-counters.schema";
import { engineTorrent } from "../db/engine/engine-torrent.schema";
import { transferSnapshots } from "../db/transfer/transfer-snapshot.schema";
import type { TorrentMeta } from "./engine.types";
import type { CounterState } from "./transfer-counters";

export type EngineTorrentMeta = TorrentMeta & {
	folderPresetId: string | null;
	completedAt: Date | null;
};

/** What brotracker knows about a torrent's files on disk, and the person's wish to keep it. */
export type TorrentFileState = {
	/** Absolute paths once seen complete on disk. */
	seenFiles: string[];
	/** Absolute paths deleted outside brotracker. */
	goneFiles: string[];
	isKept: boolean;
	isCompleted: boolean;
};

export const EMPTY_FILE_STATE: TorrentFileState = {
	seenFiles: [],
	goneFiles: [],
	isKept: false,
	isCompleted: false,
};

export type EngineTorrentRepository = {
	listFileStates(): Promise<Map<string, TorrentFileState>>;
	getFileState(hash: string): Promise<TorrentFileState>;
	saveFileState(
		hash: string,
		patch: Partial<Omit<TorrentFileState, "isCompleted">>,
	): Promise<void>;
	listMeta(): Promise<Map<string, EngineTorrentMeta>>;
	getMeta(hash: string): Promise<EngineTorrentMeta | null>;
	upsertMeta(
		hash: string,
		meta: {
			topicId: string | null;
			folderPresetId: string | null;
			addedAt?: Date;
		},
	): Promise<void>;
	deleteMeta(hashes: string[]): Promise<void>;
	markCompleted(hash: string, at: Date): Promise<void>;
	loadCounters(): Promise<CounterState | null>;
	saveCounters(state: CounterState): Promise<void>;
	latestTransferSnapshot(): Promise<{
		downloadedBytes: number;
		uploadedBytes: number;
	} | null>;
};

function fromRow(row: typeof engineTorrent.$inferSelect): EngineTorrentMeta {
	return {
		topicId: row.topicId,
		addedAt: row.addedAt,
		folderPresetId: row.folderPresetId,
		completedAt: row.completedAt,
	};
}

function toFileState(row: typeof engineTorrent.$inferSelect): TorrentFileState {
	return {
		seenFiles: row.seenFiles,
		goneFiles: row.goneFiles,
		isKept: row.isKept,
		isCompleted: row.completedAt !== null,
	};
}

export function createEngineTorrentRepository(
	database: typeof db = db,
): EngineTorrentRepository {
	return {
		async listFileStates() {
			const rows = await database.select().from(engineTorrent);
			return new Map(rows.map((row) => [row.infoHash, toFileState(row)]));
		},

		async getFileState(hash) {
			const [row] = await database
				.select()
				.from(engineTorrent)
				.where(eq(engineTorrent.infoHash, hash.toLowerCase()))
				.limit(1);
			return row ? toFileState(row) : EMPTY_FILE_STATE;
		},

		async saveFileState(hash, patch) {
			await database
				.insert(engineTorrent)
				.values({ infoHash: hash.toLowerCase(), ...patch })
				.onConflictDoUpdate({ target: engineTorrent.infoHash, set: patch });
		},

		async listMeta() {
			const rows = await database.select().from(engineTorrent);
			const meta = new Map<string, EngineTorrentMeta>();
			for (const row of rows) {
				meta.set(row.infoHash, fromRow(row));
			}
			return meta;
		},

		async getMeta(hash) {
			const infoHash = hash.toLowerCase();
			const rows = await database
				.select()
				.from(engineTorrent)
				.where(eq(engineTorrent.infoHash, infoHash))
				.limit(1);
			const row = rows[0];
			return row ? fromRow(row) : null;
		},

		async upsertMeta(hash, meta) {
			const infoHash = hash.toLowerCase();
			await database
				.insert(engineTorrent)
				.values({
					infoHash,
					topicId: meta.topicId,
					folderPresetId: meta.folderPresetId,
					...(meta.addedAt ? { addedAt: meta.addedAt } : {}),
				})
				.onConflictDoUpdate({
					target: engineTorrent.infoHash,
					set: {
						topicId: meta.topicId,
						folderPresetId: meta.folderPresetId,
						...(meta.addedAt ? { addedAt: meta.addedAt } : {}),
					},
				});
		},

		async deleteMeta(hashes) {
			if (hashes.length === 0) {
				return;
			}
			await database.delete(engineTorrent).where(
				inArray(
					engineTorrent.infoHash,
					hashes.map((h) => h.toLowerCase()),
				),
			);
		},

		async markCompleted(hash, at) {
			await database
				.update(engineTorrent)
				.set({ completedAt: at })
				.where(
					and(
						eq(engineTorrent.infoHash, hash.toLowerCase()),
						isNull(engineTorrent.completedAt),
					),
				);
		},

		async loadCounters() {
			const rows = await database
				.select()
				.from(engineCounters)
				.where(eq(engineCounters.id, "total"))
				.limit(1);
			const row = rows[0];
			if (!row) {
				return null;
			}
			return {
				totalDownloaded: row.totalDownloaded,
				totalUploaded: row.totalUploaded,
				lastSessionDownloaded: row.lastSessionDownloaded,
				lastSessionUploaded: row.lastSessionUploaded,
			};
		},

		async saveCounters(state) {
			const now = new Date();
			await database
				.insert(engineCounters)
				.values({
					id: "total",
					totalDownloaded: state.totalDownloaded,
					totalUploaded: state.totalUploaded,
					lastSessionDownloaded: state.lastSessionDownloaded,
					lastSessionUploaded: state.lastSessionUploaded,
					updatedAt: now,
				})
				.onConflictDoUpdate({
					target: engineCounters.id,
					set: {
						totalDownloaded: state.totalDownloaded,
						totalUploaded: state.totalUploaded,
						lastSessionDownloaded: state.lastSessionDownloaded,
						lastSessionUploaded: state.lastSessionUploaded,
						updatedAt: now,
					},
				});
		},

		async latestTransferSnapshot() {
			const rows = await database
				.select()
				.from(transferSnapshots)
				.orderBy(desc(transferSnapshots.day))
				.limit(1);
			const row = rows[0];
			if (!row) {
				return null;
			}
			return {
				downloadedBytes: row.downloadedBytes,
				uploadedBytes: row.uploadedBytes,
			};
		},
	};
}
