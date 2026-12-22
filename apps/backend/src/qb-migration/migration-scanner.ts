import {
	type PathMapping,
	planMigration,
	type PlannedItem,
	toQbItem,
} from "./plan-migration";
import type { QbittorrentTorrent, QbittorrentTorrentFile } from "./qb.types";

export type MigrationScannerDeps = {
	getTorrents: () => Promise<QbittorrentTorrent[]>;
	getTorrentFiles: (hash: string) => Promise<QbittorrentTorrentFile[]>;
	/** The engine's torrent hashes, lower-cased: used for the `already_in_engine` check. */
	listEngineHashes: () => Promise<Set<string>>;
};

export type MigrationScanner = {
	buildPlannedItems: (mappings: PathMapping[]) => Promise<PlannedItem[]>;
};

/**
 * Loads qB's torrents (with their files) and the engine's current hashes, and plans
 * the migration. This is the orchestration behind the router's `scan`/`plan`
 * endpoints, kept out of the router so it can be unit-tested with fake deps.
 */
export function createMigrationScanner(
	deps: MigrationScannerDeps,
): MigrationScanner {
	async function loadQbItems() {
		const torrents = await deps.getTorrents();
		return Promise.all(
			torrents.map(async (torrent) => {
				const files = await deps.getTorrentFiles(torrent.hash);
				return toQbItem(torrent, files);
			}),
		);
	}

	return {
		async buildPlannedItems(mappings: PathMapping[]): Promise<PlannedItem[]> {
			const [qbItems, engineHashes] = await Promise.all([
				loadQbItems(),
				deps.listEngineHashes(),
			]);
			return planMigration(qbItems, mappings, engineHashes);
		},
	};
}
