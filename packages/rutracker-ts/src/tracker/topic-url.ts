import { KINOZAL_URL } from "./search-engine/kinozal/constants";
import { rutorTopicUrl } from "./search-engine/rutor/hosts";
import { RUTRACKER_URL } from "./search-engine/rutracker/constants";
import { parseTorrentId } from "./torrent-id";

/** The tracker page of a namespaced topic id. Throws on a malformed id. */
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
