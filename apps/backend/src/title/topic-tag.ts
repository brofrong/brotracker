import { KINOZAL_URL } from "@brotracker/rutracker-ts/tracker/search-engine/kinozal/constants";
import {
	isKinozalDownloadUrl,
	isKinozalSiteHostname,
} from "@brotracker/rutracker-ts/tracker/search-engine/kinozal/hosts";
import {
	rutorDownloadId,
	rutorDownloadUrl,
	rutorTopicId,
	rutorTopicUrl,
} from "@brotracker/rutracker-ts/tracker/search-engine/rutor/hosts";
import { RUTRACKER_URL } from "@brotracker/rutracker-ts/tracker/search-engine/rutracker/constants";
import {
	formatTorrentId,
	parseTorrentId,
	type TrackerSource,
} from "@brotracker/rutracker-ts/tracker/torrent-id";

import type { TopicLiveTorrent } from "./title.types";

export function topicUrlFromId(topicId: string): string {
	const { source, rawId } = parseTorrentId(topicId);
	if (source === "kinozal") {
		return `${KINOZAL_URL}/details.php?id=${rawId}`;
	}
	if (source === "rutor") {
		return rutorTopicUrl(rawId);
	}
	return `${RUTRACKER_URL}/forum/viewtopic.php?t=${rawId}`;
}

export function torrentFileUrlFromId(topicId: string): string {
	const { source, rawId } = parseTorrentId(topicId);
	if (source === "kinozal") {
		return `${KINOZAL_URL}/download.php?id=${rawId}`;
	}
	if (source === "rutor") {
		return rutorDownloadUrl(rawId);
	}
	return `${RUTRACKER_URL}/forum/dl.php?t=${rawId}`;
}

function extractKinozalTopicId(url: URL): string | null {
	if (url.pathname === "/download.php" && isKinozalDownloadUrl(url.href)) {
		const id = url.searchParams.get("id");
		if (id && /^\d+$/.test(id)) {
			return formatTorrentId("kinozal", id);
		}
		return null;
	}

	if (url.pathname === "/details.php" && isKinozalSiteHostname(url.hostname)) {
		const id = url.searchParams.get("id");
		if (id && /^\d+$/.test(id)) {
			return formatTorrentId("kinozal", id);
		}
	}
	return null;
}

function extractRutorTopicId(url: URL): string | null {
	const id = rutorDownloadId(url.href) ?? rutorTopicId(url.href);
	return id ? formatTorrentId("rutor", id) : null;
}

function extractRutrackerTopicId(url: URL): string | null {
	const rutrackerHost = new URL(RUTRACKER_URL).hostname;
	if (url.hostname !== rutrackerHost) {
		return null;
	}
	if (
		url.pathname !== "/forum/viewtopic.php" &&
		url.pathname !== "/forum/dl.php"
	) {
		return null;
	}
	const topicId = url.searchParams.get("t");
	if (!topicId || !/^\d+$/.test(topicId)) {
		return null;
	}
	return formatTorrentId("rutracker", topicId);
}

export function extractTopicId(url: string): string | null {
	try {
		const parsed = new URL(url);
		return (
			extractKinozalTopicId(parsed) ??
			extractRutorTopicId(parsed) ??
			extractRutrackerTopicId(parsed)
		);
	} catch {
		return null;
	}
}

/** A legacy bare rutracker digit id (e.g. "123") becomes "rutracker:123"; anything else passes through unchanged. */
export function normalizeTopicId(topicId: string): string {
	if (/^\d+$/.test(topicId)) {
		return formatTorrentId("rutracker", topicId);
	}
	return topicId;
}

export type TopicTransfer = {
	hash: string;
	progress: number;
	stateKind: string;
	stateLabel: string;
	downloadSpeed: number;
	etaSeconds: number | null;
};

export function findTransferForTopic(
	topicId: string,
	torrents: TopicLiveTorrent[],
): TopicTransfer | null {
	const normalized = normalizeTopicId(topicId);
	for (const torrent of torrents) {
		if (
			torrent.topicId !== null &&
			normalizeTopicId(torrent.topicId) === normalized
		) {
			return {
				hash: torrent.hash,
				progress: torrent.progress,
				stateKind: torrent.stateKind,
				stateLabel: torrent.stateLabel,
				downloadSpeed: torrent.downloadSpeed,
				etaSeconds: torrent.etaSeconds,
			};
		}
	}
	return null;
}

export function trackerSourceFromTopicId(topicId: string): TrackerSource {
	return parseTorrentId(topicId).source;
}
