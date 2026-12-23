import {
	type CheckResult,
	checkTopicNow,
	type RecordWatchEventInput,
} from "./check-topic-now";
import { enqueueNightlyWatchTasks } from "./enqueue-nightly-tasks";
import { processWatchTask } from "./process-watch-task";
import { syncWatchesFromEngine } from "./sync-watches-from-engine";
import type { Watch, WatchDeps } from "./watch.types";

export function createWatch(deps: WatchDeps): Watch {
	async function recordEvent(event: RecordWatchEventInput): Promise<void> {
		await deps.store.appendEvent({
			id: crypto.randomUUID(),
			titleId: event.titleId,
			topicUrl: event.topicUrl,
			kind: event.kind,
			message: event.message,
			previousSize: event.previousSize ?? null,
			newSize: event.newSize ?? null,
			createdAt: deps.now(),
		});
	}

	async function checkTopicNowBound(input: {
		topicUrl: string;
	}): Promise<CheckResult> {
		return checkTopicNow(input, {
			loadWatch: deps.store.loadByTopicUrl,
			saveWatch: deps.store.save,
			fetchTorrentBytes: deps.tracker.fetchTorrentBytes,
			fetchTopicMeta: deps.tracker.fetchTopicMeta,
			replaceTorrent: deps.transfers.replaceTorrent,
			now: deps.now,
			recordEvent,
		});
	}

	async function processTask(taskId: string) {
		return processWatchTask(
			{ taskId },
			{
				loadTask: deps.store.loadTask,
				saveTask: deps.store.saveTask,
				checkTopicNow: checkTopicNowBound,
				now: deps.now,
			},
		);
	}

	async function syncFromEngine() {
		return syncWatchesFromEngine({
			listTorrents: deps.transfers.listEngineTorrents,
			getSeriesPath: deps.transfers.getSeriesPath,
			loadWatch: deps.store.loadByTopicUrl,
			saveWatch: deps.store.save,
			isCompletePack: deps.isCompletePack,
			now: deps.now,
			isIgnoredTopic: deps.store.isIgnoredTopic,
		});
	}

	async function enqueueNightly() {
		return enqueueNightlyWatchTasks({
			listTrackingWatches: deps.store.listTracking,
			hasPendingTask: deps.store.hasPending,
			createTask: deps.store.createTask,
		});
	}

	return {
		syncFromEngine,
		processTask,
		checkTopicNow: checkTopicNowBound,
		enqueueTask: deps.store.createTask,
		enqueueNightly,
		listPendingTaskIds: deps.store.listPendingIds,
		loadByTopicUrl: deps.store.loadByTopicUrl,
		loadByTitleId: deps.store.loadByTitleId,
		save: deps.store.save,
		isCompletePack: deps.isCompletePack,
		now: deps.now,
		listRecentEvents: deps.store.listRecentEvents,
		recordEvent,
	};
}

export type { Watch, WatchDeps } from "./watch.types";
