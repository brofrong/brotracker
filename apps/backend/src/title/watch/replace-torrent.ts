export class ReplaceTorrentError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ReplaceTorrentError";
	}
}

export type ReplaceEngineTorrent = {
	hash: string;
	savePath: string;
	topicId: string | null;
};

/** Where the replacement goes: back into the existing torrent's own folder, or a fresh series preset. */
export type ReplacementTarget = { outputFolder: string } | { presetKind: "tv" };

export type ReplaceTorrentDeps = {
	listTorrents: () => Promise<ReplaceEngineTorrent[]>;
	removeKeepFiles: (hash: string) => Promise<void>;
	addTorrent: (
		bytes: Uint8Array,
		target: ReplacementTarget,
		topicId: string,
	) => Promise<void>;
	/** Only used to fail fast when series downloads aren't configured at all. */
	seriesFolder: () => Promise<string | null>;
};

/**
 * Replaces the torrent that backs a watched topic with a freshly fetched one
 * (the tracker re-registered it with new episodes/content). Removing with
 * `keepFiles` and re-adding into the same `savePath` lets rqbit re-check the
 * existing files and fetch only what's new; with no existing torrent, the
 * new one lands in the default series preset.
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
			await deps.removeKeepFiles(existing.hash);
		}

		await deps.addTorrent(
			input.torrentBytes,
			existing ? { outputFolder: existing.savePath } : { presetKind: "tv" },
			input.topicId,
		);
	};
}
