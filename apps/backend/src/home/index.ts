import { EngineUnavailableError } from "../engine/engine.types";
import { engine } from "../engine/index";
import { resolveTmdbCredentials } from "../settings/provider-settings";
import { getTitleWatchFeed, listWatchlistRecords } from "../title";
import { logger } from "../utils/logger";
import { createHome } from "./home";
import { createDiscover } from "./tmdb-discover";
import { getTodayTraffic } from "./today-traffic";
import {
	getRecentSpeeds,
	getTransferHistory,
	recordSpeedSample,
	recordTransferSnapshot,
	toTransferStats,
} from "./transfer-history";
import { createTransferPulse } from "./transfer-pulse";

const TITLE_WATCH_FEED_LIMIT = 20;

export const home = createHome({
	getTransferStats: async () => {
		try {
			const stats = toTransferStats(await engine.getTransferStats());
			recordTransferSnapshot(stats).catch((err: unknown) => {
				logger.warn({ err }, "Failed to record transfer snapshot");
			});
			recordSpeedSample(stats).catch((err: unknown) => {
				logger.warn({ err }, "Failed to record speed sample");
			});
			return stats;
		} catch (error) {
			if (error instanceof EngineUnavailableError) {
				return null;
			}
			throw error;
		}
	},
	getTransferHistory,
	getRecentSpeeds,
	getTitleWatchEvents: () => getTitleWatchFeed(TITLE_WATCH_FEED_LIMIT),
	getTitleNames: async () =>
		new Map(
			(await listWatchlistRecords()).flatMap((watch) =>
				watch.titleId && watch.titleName
					? [[watch.titleId, watch.titleName] as const]
					: [],
			),
		),
});

/** TMDB lists for Home, cached for the life of the process. */
export const discover = createDiscover({
	resolveCredentials: resolveTmdbCredentials,
});

export const transferPulse = createTransferPulse({
	getSpeeds: () => engine.getTransferStats(),
	listStates: async () =>
		(await engine.listTorrents()).map((torrent) => torrent.stateKind),
	getToday: () => getTodayTraffic(),
	getRecentSpeeds,
});

export type {
	ComposeResponse,
	ComposeWidgetRequest,
	Home,
	SpeedSamplePoint,
	TitleWatchFeed,
	TitleWatchFeedItem,
	TransferDay,
	TransferStats,
	WidgetEnvelope,
} from "./home";
