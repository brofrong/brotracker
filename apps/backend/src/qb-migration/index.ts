import { access } from "node:fs/promises";

import { engine } from "../engine/index";
import { createMigrationRunner } from "./migration-runner";
import { createMigrationScanner } from "./migration-scanner";
import {
	deleteTorrentKeepFiles,
	exportTorrent,
	getTorrentFiles,
	getTorrents,
	pauseTorrent,
} from "./qb.client";

async function pathExists(p: string): Promise<boolean> {
	try {
		await access(p);
		return true;
	} catch {
		return false;
	}
}

async function listEngineHashes(): Promise<Set<string>> {
	const torrents = await engine.listTorrents();
	return new Set(torrents.map((torrent) => torrent.id.toLowerCase()));
}

export const migrationRunner = createMigrationRunner({
	qb: {
		pause: pauseTorrent,
		exportTorrent,
		deleteKeepFiles: deleteTorrentKeepFiles,
	},
	engine,
	pathExists,
	sleep: (ms) => Bun.sleep(ms),
	now: () => Date.now(),
});

export const migrationScanner = createMigrationScanner({
	getTorrents,
	getTorrentFiles,
	listEngineHashes,
});

export type { MigrationItemResult, MigrationStatus } from "./migration-runner";
export type { PathMapping, PlannedItem, QbItem } from "./plan-migration";
