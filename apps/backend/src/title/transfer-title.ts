import { extractTopicId } from "./topic-tag";

/**
 * Finds the Title of a transfer. Priority: a manual `qb:<hash>` link, then a
 * `topic:<id>` link recorded on add, then a TitleWatch for the same torrent
 * hash or Topic.
 */
export function createTransferTitleResolver(
	links: Record<string, string>,
	watches: Array<{
		topicUrl: string | null;
		titleId: string;
		qbHash: string | null;
	}>,
): (hash: string, topicId: string | null) => string | undefined {
	const watchByHash = new Map<string, string>();
	const watchByTopicId = new Map<string, string>();
	for (const watch of watches) {
		if (watch.qbHash) {
			watchByHash.set(watch.qbHash, watch.titleId);
		}
		const topicId = watch.topicUrl ? extractTopicId(watch.topicUrl) : null;
		if (topicId) {
			watchByTopicId.set(topicId, watch.titleId);
		}
	}

	return (hash, topicId) =>
		links[`qb:${hash}`] ??
		(topicId ? links[`topic:${topicId}`] : undefined) ??
		watchByHash.get(hash) ??
		(topicId ? watchByTopicId.get(topicId) : undefined);
}
