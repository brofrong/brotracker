import type { LiveTorrent } from "../engine/engine.types";
import { EngineUnavailableError } from "../engine/engine.types";
import type { TopicLiveTorrent } from "./title.types";
import type { EngineTorrentSummary } from "./watch/sync-watches-from-engine";

/** The one engine capability every mapper below needs — just enough to stay testable without a full `Engine` fake. */
export type EngineTorrentsSource = {
	listTorrents: () => Promise<LiveTorrent[]>;
};

function toTopicLiveTorrent(torrent: LiveTorrent): TopicLiveTorrent {
	return {
		hash: torrent.id,
		progress: torrent.progress,
		stateKind: torrent.stateKind,
		stateLabel: torrent.stateLabel,
		downloadSpeed: torrent.downloadSpeed,
		etaSeconds: torrent.etaSeconds,
		topicId: torrent.topicId,
	};
}

function toEngineTorrentSummary(torrent: LiveTorrent): EngineTorrentSummary {
	return {
		hash: torrent.id,
		name: torrent.name,
		savePath: torrent.savePath,
		topicId: torrent.topicId,
		size: torrent.size,
	};
}

/** Engine down ⇒ backend keeps serving: `EngineUnavailableError` maps to `[]`; any other error rethrows. */
async function listOrEmpty<T>(
	engine: EngineTorrentsSource,
	toItem: (torrent: LiveTorrent) => T,
): Promise<T[]> {
	try {
		const torrents = await engine.listTorrents();
		return torrents.map(toItem);
	} catch (error) {
		if (error instanceof EngineUnavailableError) {
			return [];
		}
		throw error;
	}
}

/** `TopicLiveTorrent[]` view of the engine's live torrents, for title/watchlist UI. */
export function createListTopicTorrents(
	engine: EngineTorrentsSource,
): () => Promise<TopicLiveTorrent[]> {
	return () => listOrEmpty(engine, toTopicLiveTorrent);
}

/** `EngineTorrentSummary[]` view of the engine's live torrents, for watch sync/replace. */
export function createListEngineTorrents(
	engine: EngineTorrentsSource,
): () => Promise<EngineTorrentSummary[]> {
	return () => listOrEmpty(engine, toEngineTorrentSummary);
}
