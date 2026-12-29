export class ReplaceTorrentError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ReplaceTorrentError";
	}
}

export type ReplaceEngineTorrent = {
	hash: string;
	topicId: string | null;
};

export type ReplaceTorrentDeps = {
	listTorrents: () => Promise<ReplaceEngineTorrent[]>;
	/** Swaps the torrent in its own folder and deletes files the new one no longer has. */
	replaceInPlace: (
		hash: string,
		bytes: Uint8Array,
		topicId: string,
	) => Promise<void>;
	/** Adds into the default series preset. */
	addToSeries: (bytes: Uint8Array, topicId: string) => Promise<void>;
	/** Only used to fail fast when series downloads aren't configured at all. */
	seriesFolder: () => Promise<string | null>;
};

/**
 * Replaces the torrent that backs a watched topic with a freshly fetched one
 * (the tracker re-registered it with new episodes/content). It goes into the
 * same folder, so rqbit re-checks the episodes already there and fetches only
 * what's new; with no existing torrent, the new one lands in the default series
 * preset.
 */
export function createReplaceTorrent(deps: ReplaceTorrentDeps) {
	return async function replaceTorrent(input: {
		topicId: string;
		torrentBytes: Uint8Array;
	}): Promise<void> {
		const seriesFolder = await deps.seriesFolder();
		if (!seriesFolder) {
			throw new ReplaceTorrentError("Путь для сериалов не задан в настройках");
		}

		const torrents = await deps.listTorrents();
		const existing = torrents.find(
			(torrent) => torrent.topicId === input.topicId,
		);

		if (existing) {
			await deps.replaceInPlace(
				existing.hash,
				input.torrentBytes,
				input.topicId,
			);
		} else {
			await deps.addToSeries(input.torrentBytes, input.topicId);
		}
	};
}
