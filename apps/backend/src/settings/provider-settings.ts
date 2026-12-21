import { resetKinozalMirrorProbe } from "../torrent/kinozal-mirror";
import {
	clearKinozalSession,
	clearRutrackerSession,
	invalidateTracker,
} from "../torrent/torrent.tracker";
import { warmUpTracker } from "../torrent/tracker-warmup";
import { logger } from "../utils/logger";
import type { DownloadsConfig } from "./downloads-config";
import {
	loadDownloadsConfig,
	loadKinozalConfig,
	loadQbittorrentConfig,
	loadRutorConfig,
	loadRutrackerConfig,
	loadTmdbConfig,
	providerConfig,
} from "./provider-config.live";

export {
	loadDownloadsConfig,
	loadKinozalConfig,
	loadQbittorrentConfig,
	loadRutorConfig,
	loadRutrackerConfig,
	loadTmdbConfig,
	providerConfig,
};

/** Settings mutations: persist + apply provider side effects. */
export async function saveRutrackerSettings(input: {
	login: string;
	password: string;
	proxyUrl: string | null | undefined;
	enabled?: boolean;
}) {
	const result = await providerConfig.saveRutracker(input);
	if (result.effects.clearSession) {
		await clearRutrackerSession();
	}
	if (result.effects.invalidateTracker) {
		invalidateTracker("rutracker");
	}
	if (result.config.enabled) {
		void warmUpTracker("rutracker");
	}
	return result.public;
}

export async function saveKinozalSettings(input: {
	login: string;
	password: string;
	proxyUrl: string | null | undefined;
	enabled?: boolean;
	autoHost?: boolean;
	host?: string | null;
}) {
	const result = await providerConfig.saveKinozal(input);
	if (result.effects.clearSession) {
		await clearKinozalSession();
	}
	if (result.effects.invalidateTracker) {
		invalidateTracker("kinozal");
		resetKinozalMirrorProbe();
	}
	if (result.config.enabled) {
		void warmUpTracker("kinozal");
	}
	return result.public;
}

export async function saveRutorSettings(input: {
	proxyUrl: string | null | undefined;
	enabled?: boolean;
}) {
	const result = await providerConfig.saveRutor(input);
	if (result.effects.invalidateTracker) {
		invalidateTracker("rutor");
	}
	if (result.config.enabled) {
		void warmUpTracker("rutor");
	}
	return result.public;
}

export async function saveQbittorrentSettings(input: {
	url: string;
	apiKey: string;
	filmsPath: string;
	seriesPath: string;
}) {
	const result = await providerConfig.saveQbittorrent(input);
	return result.public;
}

export async function saveTmdbSettings(input: {
	apiKey: string;
	proxyUrl: string | null | undefined;
}) {
	const result = await providerConfig.saveTmdb(input);
	return result.public;
}

type DownloadsLimitsChangedHandler = (
	limits: DownloadsConfig["limits"],
) => void | Promise<void>;

/**
 * Called after `settings.downloads.set` persists the config, with the new
 * limits. Defaults to a no-op; engine composition (Task 6) injects the
 * handler that re-applies limits to rqbit. A throw here is logged and does
 * not fail the save — the config is already persisted.
 */
let onDownloadsLimitsChanged: DownloadsLimitsChangedHandler = () => {};

export function setOnDownloadsLimitsChanged(
	handler: DownloadsLimitsChangedHandler,
): void {
	onDownloadsLimitsChanged = handler;
}

export async function saveDownloadsSettings(
	input: DownloadsConfig,
): Promise<DownloadsConfig> {
	const config = await providerConfig.saveDownloads(input);
	try {
		await onDownloadsLimitsChanged(config.limits);
	} catch (error) {
		logger.warn(
			{ err: error instanceof Error ? error.message : String(error) },
			"onDownloadsLimitsChanged handler failed; downloads config was still saved",
		);
	}
	return config;
}

export type TmdbCredentials = {
	apiKey: string;
	proxyUrl: string | null;
};

/** Resolve TMDB API key + proxy from provider settings. */
export async function resolveTmdbCredentials(): Promise<
	TmdbCredentials | undefined
> {
	const stored = await loadTmdbConfig();
	if (!stored?.apiKey) {
		return undefined;
	}
	return {
		apiKey: stored.apiKey,
		proxyUrl: stored.proxyUrl ?? null,
	};
}

/** Resolve TMDB API key from provider settings. */
export async function resolveTmdbApiKey(): Promise<string | undefined> {
	const credentials = await resolveTmdbCredentials();
	return credentials?.apiKey;
}
