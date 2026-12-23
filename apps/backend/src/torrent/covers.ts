import { NoImageError } from "@brotracker/rutracker-ts/tracker/no-image-error";
import type { TrackerSource } from "@brotracker/rutracker-ts/tracker/torrent-id";
import { eq } from "drizzle-orm";

import { db } from "../db/db";
import { torrents } from "../db/torrent/torrent.schema";
import { fetchWithProxy } from "../http/fetch-with-proxy";
import {
	loadKinozalConfig,
	loadRutorConfig,
	loadRutrackerConfig,
} from "../settings/provider-config.live";
import { optimizeCover } from "../storage/cover-image";
import { publicUrl, putCover } from "../storage/s3";
import { logger } from "../utils/logger";
import { createCoverDownload } from "./cover-download";
import { createCovers, type RemoteImage } from "./cover-pipeline";
import { loadImageKeys } from "./torrent.repository";
import { getTrackerForTorrentId } from "./torrent.tracker";

const FETCH_TIMEOUT_MS = 15_000;

const CONFIG_LOADERS: Record<
	TrackerSource,
	() => Promise<{ proxyUrl: string | null } | null>
> = {
	rutracker: loadRutrackerConfig,
	kinozal: loadKinozalConfig,
	rutor: loadRutorConfig,
};

const onWarn = (message: string, context: Record<string, unknown>) =>
	logger.warn(context, message);

async function resolveImage(torrentId: string): Promise<RemoteImage> {
	const tracker = await getTrackerForTorrentId(torrentId);
	const image = await tracker.getImage(torrentId);
	if (image.isOk()) {
		return { status: "found", url: image.value };
	}
	if (image.error instanceof NoImageError) {
		return { status: "none" };
	}
	onWarn("cover fetch: getImage failed", {
		torrentId,
		err: image.error.message,
	});
	return { status: "failed" };
}

export const covers = createCovers({
	loadImageKeys,
	resolveImage,
	downloadBytes: createCoverDownload({
		fetchImage: (url, options) =>
			fetchWithProxy(url, {
				...options,
				signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
			}),
		loadProxyUrl: async (source) =>
			(await CONFIG_LOADERS[source]())?.proxyUrl ?? null,
		onWarn,
	}),
	optimize: optimizeCover,
	putCover,
	persistImageKey: async (torrentId, key) => {
		await db
			.update(torrents)
			.set({ imageKey: key })
			.where(eq(torrents.torrentId, torrentId));
	},
	publicUrl,
	now: Date.now,
	onWarn,
});
