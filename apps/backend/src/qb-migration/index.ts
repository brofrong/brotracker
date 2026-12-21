import { access } from "node:fs/promises";

import { engine } from "../engine/index";
import { createMigrationRunner } from "./migration-runner";
import {
	deleteTorrentKeepFiles,
	exportTorrent,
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

export type { MigrationItemResult, MigrationStatus } from "./migration-runner";
export type { PathMapping, PlannedItem, QbItem } from "./plan-migration";
