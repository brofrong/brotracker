import type { Engine } from "../engine/engine.types";
import { onlyFilesFor, type PlannedItem } from "./plan-migration";

/** The slice of the legacy qB client the runner needs; see `qb.client.ts`. */
export type QbClient = {
	pause: (hash: string) => Promise<void>;
	exportTorrent: (hash: string) => Promise<Uint8Array>;
	deleteKeepFiles: (hash: string) => Promise<void>;
};

export type MigrationItemResult = {
	hash: string;
	name: string;
	status:
		| "pending"
		| "running"
		| "done"
		| "partial"
		| "missing"
		| "failed"
		| "skipped";
	foundPercent: number | null;
	error: string | null;
};

export type MigrationStatus = {
	running: boolean;
	items: MigrationItemResult[];
};

export type MigrationRunnerDeps = {
	qb: QbClient;
	engine: Engine;
	pathExists: (p: string) => Promise<boolean>;
	sleep: (ms: number) => Promise<void>;
	now: () => number;
};

const POLL_INTERVAL_MS = 2000;
const CHECK_TIMEOUT_MS = 6 * 60 * 60 * 1000; // 6h, matches a very large torrent's recheck time

export type MigrationRunner = {
	/** Starts the job in the background; returns immediately. Throws if a job is already running. */
	run: (items: PlannedItem[]) => void;
	status: () => MigrationStatus;
	/** Removes each torrent from qB, keeping its downloaded files on disk. */
	removeFromQb: (hashes: string[]) => Promise<void>;
};

/**
 * Runs a one-off qB -> engine migration in the background. The job's progress lives
 * only in memory: a backend restart loses it, but that's fine — any torrent already
 * added to the engine before the restart stays there and shows up as
 * `already_in_engine` the next time the wizard scans qB.
 */
export function createMigrationRunner(
	deps: MigrationRunnerDeps,
): MigrationRunner {
	let running = false;
	let items: MigrationItemResult[] = [];

	async function waitUntilChecked(hash: string): Promise<{
		state: string;
		progressBytes: number;
		totalBytes: number;
		finished: boolean;
	} | null> {
		const deadline = deps.now() + CHECK_TIMEOUT_MS;
		let stats = await deps.engine.torrentStats(hash);
		while (stats !== null && stats.state === "initializing") {
			if (deps.now() >= deadline) {
				throw new Error(`Timed out waiting for ${hash} to finish checking`);
			}
			await deps.sleep(POLL_INTERVAL_MS);
			stats = await deps.engine.torrentStats(hash);
		}
		return stats;
	}

	async function processItem(
		item: PlannedItem,
		result: MigrationItemResult,
	): Promise<void> {
		result.status = "running";
		try {
			const bytes = await deps.qb.exportTorrent(item.hash);
			await deps.qb.pause(item.hash);

			if (item.outputFolder === null) {
				throw new Error(`Item ${item.hash} has no outputFolder`);
			}

			await deps.engine.addTorrent({
				source: { kind: "bytes", bytes },
				target: { outputFolder: item.outputFolder },
				topicId: item.topicId,
				onlyFiles: onlyFilesFor(item),
				paused: true,
				addedAt: new Date(item.addedOn * 1000),
			});

			const stats = await waitUntilChecked(item.hash);
			if (stats === null) {
				throw new Error(`Torrent ${item.hash} not found in the engine`);
			}

			if (stats.progressBytes === stats.totalBytes) {
				await deps.engine.resume([item.hash]);
				result.status = "done";
			} else {
				result.status = "partial";
				result.foundPercent = Math.floor(
					(stats.progressBytes / stats.totalBytes) * 100,
				);
			}
		} catch (error) {
			result.status = "failed";
			result.error = error instanceof Error ? error.message : String(error);
		}
	}

	return {
		run(plannedItems: PlannedItem[]): void {
			if (running) {
				throw new Error("A migration is already running");
			}
			running = true;

			items = plannedItems.map((item) => ({
				hash: item.hash,
				name: item.name,
				status: item.status === "ready" ? "pending" : "skipped",
				foundPercent: null,
				error: null,
			}));

			void (async () => {
				try {
					for (let i = 0; i < plannedItems.length; i++) {
						const planned = plannedItems[i];
						const result = items[i];
						if (!planned || !result || planned.status !== "ready") {
							continue;
						}
						if (
							planned.checkPath === null ||
							!(await deps.pathExists(planned.checkPath))
						) {
							result.status = "missing";
							continue;
						}
						await processItem(planned, result);
					}
				} finally {
					running = false;
				}
			})();
		},

		status(): MigrationStatus {
			return { running, items: items.map((item) => ({ ...item })) };
		},

		async removeFromQb(hashes: string[]): Promise<void> {
			for (const hash of hashes) {
				await deps.qb.deleteKeepFiles(hash);
			}
		},
	};
}
