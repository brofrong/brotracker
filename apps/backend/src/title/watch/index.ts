import { eq } from "drizzle-orm";

import { db } from "../../db/db";
import { torrents } from "../../db/torrent/torrent.schema";
import { EngineUnavailableError } from "../../engine/engine.types";
import { engine } from "../../engine/index";
import { presetForKind, presetPath } from "../../settings/downloads-config";
import { loadDownloadsConfig } from "../../settings/provider-config.live";
import { getTrackerForTorrentId } from "../../torrent/torrent.tracker";
import { env } from "../../utils/env";
import { extractTopicId, torrentFileUrlFromId } from "../topic-tag";
import { isCompletePack } from "./episode-progress";
import { createNightlyWorker } from "./nightly-worker";
import { createReplaceTorrent } from "./replace-torrent";
import {
	appendWatchEvent,
	listRecentWatchEvents,
} from "./title-watch-event.repository";
import {
	deleteWatch,
	listWatchesByState,
	listWatchlistRecords,
	loadWatchById,
	loadWatchByTitleId,
	loadWatchByTopicUrl,
	saveWatch,
} from "./title-watch.repository";
import { createWatch } from "./watch";
import {
	createWatchTask,
	hasPendingWatchTask,
	listPendingWatchTaskIds,
	listTrackingWatches,
	loadWatchTask,
	saveWatchTask,
} from "./watch-task.repository";

export async function listEngineTorrents() {
	try {
		const liveTorrents = await engine.listTorrents();
		return liveTorrents.map((torrent) => ({
			hash: torrent.id,
			name: torrent.name,
			savePath: torrent.savePath,
			topicId: torrent.topicId,
			size: torrent.size,
		}));
	} catch (error) {
		if (error instanceof EngineUnavailableError) {
			return [];
		}
		throw error;
	}
}

async function getSeriesPath(): Promise<string | null> {
	const config = await loadDownloadsConfig();
	const preset = presetForKind(config, "tv");
	return presetPath(env.DOWNLOADS_DIR, preset);
}

async function fetchTorrentBytes(torrentFileUrl: string): Promise<Uint8Array> {
	const topicId = extractTopicId(torrentFileUrl);
	if (!topicId) {
		throw new Error("Некорректный torrent URL");
	}
	const tracker = await getTrackerForTorrentId(topicId);
	const file = await tracker.getTorrent(torrentFileUrl);
	if (file.isErr()) {
		throw file.error;
	}
	return file.value;
}

async function fetchTopicMeta(topicUrl: string) {
	const topicId = extractTopicId(topicUrl);
	if (!topicId) {
		throw new Error("Некорректный topic URL");
	}

	const rows = await db
		.select()
		.from(torrents)
		.where(eq(torrents.torrentId, topicId))
		.limit(1);
	const row = rows[0];

	return {
		size: row?.size ?? 0,
		registeredAt: row?.registeredAt?.toISOString() ?? null,
		torrentFileUrl: row?.torrentFileUrl ?? torrentFileUrlFromId(topicId),
	};
}

const replaceTorrent = createReplaceTorrent({
	listTorrents: async () => {
		const liveTorrents = await engine.listTorrents();
		return liveTorrents.map((torrent) => ({
			hash: torrent.id,
			savePath: torrent.savePath,
			topicId: torrent.topicId,
		}));
	},
	removeKeepFiles: (hash) => engine.remove([hash], { deleteFiles: false }),
	addTorrent: (bytes, target, topicId) =>
		engine
			.addTorrent({
				source: { kind: "bytes", bytes },
				target,
				topicId,
			})
			.then(() => undefined),
	seriesFolder: getSeriesPath,
});

export const watch = createWatch({
	store: {
		loadById: loadWatchById,
		loadByTopicUrl: loadWatchByTopicUrl,
		loadByTitleId: loadWatchByTitleId,
		save: saveWatch,
		delete: deleteWatch,
		listByState: listWatchesByState,
		listWatchlist: listWatchlistRecords,
		listTracking: listTrackingWatches,
		appendEvent: appendWatchEvent,
		listRecentEvents: listRecentWatchEvents,
		createTask: createWatchTask,
		loadTask: loadWatchTask,
		saveTask: saveWatchTask,
		hasPending: hasPendingWatchTask,
		listPendingIds: listPendingWatchTaskIds,
	},
	transfers: {
		listEngineTorrents,
		replaceTorrent,
		getSeriesPath,
	},
	tracker: {
		fetchTorrentBytes,
		fetchTopicMeta,
	},
	isCompletePack,
	now: () => new Date().toISOString(),
});

export function getTitleWatchFeed(limit: number) {
	return watch.listRecentEvents(limit);
}

export const nightlyWorker = createNightlyWorker({
	sync: () => watch.syncFromEngine(),
	enqueue: () => watch.enqueueNightly(),
	listPendingTaskIds: () => watch.listPendingTaskIds(),
	processTask: (taskId) => watch.processTask(taskId),
	now: () => new Date(),
});

export {
	createNightlyWorker,
	type NightlyRunNowResult,
	type NightlyTickResult,
	type NightlyWorker,
} from "./nightly-worker";
export {
	deleteWatch,
	listTitledWatches,
	listWatchesByState,
	listWatchlistRecords,
	loadWatchById,
} from "./title-watch.repository";
export { createWatch } from "./watch";
export type {
	TitleWatchRecord,
	WaitingOutcome,
	Watch,
	WatchDeps,
	WatchState,
} from "./watch.types";
