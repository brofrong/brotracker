import { eq } from "drizzle-orm";

import { db } from "../../db/db";
import { torrents } from "../../db/torrent/torrent.schema";
import { engine } from "../../engine/index";
import { seriesPathFor } from "../../settings/downloads-config";
import { loadDownloadsConfig } from "../../settings/provider-config.live";
import { resolveTmdbCredentials } from "../../settings/provider-settings";
import { getTrackerForTorrentId } from "../../torrent/torrent.tracker";
import { env } from "../../utils/env";
import {
	createListEngineTorrents,
	createListTopicTorrents,
} from "../engine-torrents";
import { extractTopicId, torrentFileUrlFromId } from "../topic-tag";
import { createCompletion } from "./completion";
import { isCompletePack } from "./episode-progress";
import { createFetchTitleSchedule } from "./fetch-title-schedule";
import { createNightlyWorker } from "./nightly-worker";
import type { PackFacts } from "./pack-progress";
import { createReplaceTorrent } from "./replace-torrent";
import {
	appendWatchEvent,
	listRecentWatchEvents,
} from "./title-watch-event.repository";
import {
	deleteWatch,
	isIgnoredTopic,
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

export const listEngineTorrents = createListEngineTorrents(engine);
const listTopicTorrents = createListTopicTorrents(engine);
const now = () => new Date().toISOString();

/** `null` when no preset has kind `tv`: sync then upserts nothing and replace-torrent refuses. */
async function getSeriesPath(): Promise<string | null> {
	return seriesPathFor(env.DOWNLOADS_DIR, await loadDownloadsConfig());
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
	listTorrents: listEngineTorrents,
	replaceInPlace: async (hash, bytes, topicId) => {
		await engine.replace(hash, { source: { kind: "bytes", bytes }, topicId });
	},
	addToSeries: async (bytes, topicId) => {
		await engine.addTorrent({
			source: { kind: "bytes", bytes },
			target: { presetKind: "tv" },
			topicId,
		});
	},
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
		isIgnoredTopic,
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
	now,
});

export const fetchTitleSchedule = createFetchTitleSchedule({
	resolveCredentials: resolveTmdbCredentials,
	now,
});

/** Files of a series torrent plus its tracker title from the catalog cache. */
async function loadPack(input: {
	hash: string;
	topicId: string;
}): Promise<PackFacts | null> {
	const detail = await engine.torrentDetail(input.hash);
	if (!detail) return null;
	const rows = await db
		.select({ title: torrents.title })
		.from(torrents)
		.where(eq(torrents.torrentId, input.topicId))
		.limit(1);
	return {
		releaseTitle: rows[0]?.title ?? null,
		torrentName: detail.name,
		files: detail.files.map((file) => ({
			path: file.path,
			included: file.included,
			done: file.progressBytes >= file.length,
			playable: file.playable,
			isSample: file.isSample,
		})),
	};
}

export const completion = createCompletion({
	listByState: listWatchesByState,
	loadById: loadWatchById,
	saveWatch,
	fetchSchedule: fetchTitleSchedule,
	listTopicTorrents,
	loadPack,
	recordEvent: watch.recordEvent,
	now,
});

export function getTitleWatchFeed(limit: number) {
	return watch.listRecentEvents(limit);
}

export const nightlyWorker = createNightlyWorker({
	// What is over leaves the queue before tonight's checks are put into it.
	sync: async () => {
		await watch.syncFromEngine();
		await completion.run();
	},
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
	listRecentWatchEvents,
	listWatchHistory,
} from "./title-watch-event.repository";
export {
	deleteWatch,
	listTitledWatches,
	listWatchesByState,
	listWatchedTitles,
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
