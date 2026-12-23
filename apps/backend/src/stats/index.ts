import { statfs } from "node:fs/promises";

import { EngineUnavailableError } from "../engine/engine.types";
import { engine } from "../engine/index";
import { skipWhileRunning } from "../engine/skip-while-running";
import { providerConfig } from "../settings/provider-config.live";
import { env } from "../utils/env";
import { logger } from "../utils/logger";
import { type ActivitySample, createActivityLog } from "./activity-log";
import { createStats } from "./stats";
import { createStatsRepository } from "./stats.repository";

const TORRENT_LOG_INTERVAL_MS = 60_000;

const activityLog = createActivityLog();

export const stats = createStats({
	repo: createStatsRepository(),
	loadPresets: async () => (await providerConfig.loadDownloads()).presets,
	diskSpace: async () => {
		try {
			const { bavail, blocks, bsize } = await statfs(env.DOWNLOADS_DIR);
			return { freeBytes: bavail * bsize, totalBytes: blocks * bsize };
		} catch {
			return null;
		}
	},
	now: () => new Date(),
});

export function recordActivity(
	sample: ActivitySample,
	now: Date,
): Promise<void> {
	return activityLog.recordActivity(sample, now);
}

/** Logs what each torrent has uploaded, once a minute. Returns a stop function. */
export function startTorrentLog(
	intervalMs: number = TORRENT_LOG_INTERVAL_MS,
): () => void {
	const tick = skipWhileRunning(async () => {
		try {
			const torrents = await engine.listTorrents();
			await activityLog.recordTorrents(
				torrents.map((torrent) => ({
					infoHash: torrent.id,
					name: torrent.name,
					sizeBytes: torrent.size,
					sessionUploadedBytes: torrent.sessionUploadedBytes,
					topicId: torrent.topicId,
					folderPresetId: torrent.folderPresetId,
					addedAt:
						torrent.addedOn > 0 ? new Date(torrent.addedOn * 1000) : null,
				})),
				new Date(),
			);
		} catch (err) {
			if (!(err instanceof EngineUnavailableError)) {
				logger.warn({ err }, "Torrent upload log failed");
			}
		}
	});
	void tick();
	const interval = setInterval(() => void tick(), intervalMs);
	return () => clearInterval(interval);
}
