import { parseTorrentId } from "@brotracker/rutracker-ts/tracker/torrent-id";

/** `rutracker:1` and the legacy bare `1` are the same topic. */
function topicKey(topicId: string): string {
	try {
		const { source, rawId } = parseTorrentId(topicId);
		return `${source}:${rawId}`;
	} catch {
		return topicId;
	}
}

/** Engine transfers by the release they were added from. */
export function transfersByTorrentId<T extends { topicId: string | null }>(
	transfers: T[],
): Map<string, T> {
	const byId = new Map<string, T>();
	for (const transfer of transfers) {
		if (transfer.topicId !== null) {
			byId.set(topicKey(transfer.topicId), transfer);
		}
	}
	return byId;
}
