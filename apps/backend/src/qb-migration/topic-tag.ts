import {
	formatTorrentId,
	parseTorrentId,
} from "@brotracker/rutracker-ts/tracker/torrent-id";

/**
 * The qBittorrent-era topic tag: before the engine stored `topicId` natively,
 * brotracker tagged qB torrents with `brotracker:topic:<id>` to link them back
 * to a Title. Kept only for the R1 -> rqbit migration (Task 11).
 */
export const TOPIC_TAG_PREFIX = "brotracker:topic:";

export function topicTag(topicId: string): string {
	return `${TOPIC_TAG_PREFIX}${topicId}`;
}

export function extractTopicIdFromTags(tags: string): string | null {
	for (const part of tags.split(",")) {
		const tag = part.trim();
		if (!tag.startsWith(TOPIC_TAG_PREFIX)) {
			continue;
		}
		const suffix = tag.slice(TOPIC_TAG_PREFIX.length);
		if (/^\d+$/.test(suffix)) {
			return formatTorrentId("rutracker", suffix);
		}
		try {
			parseTorrentId(suffix);
			return suffix;
		} catch {
			// Ignore invalid ID formats
		}
	}
	return null;
}

export type TaggedLiveTorrent = {
	hash: string;
	progress: number;
	stateKind: string;
	stateLabel: string;
	downloadSpeed: number;
	etaSeconds: number;
	tags: string;
};
