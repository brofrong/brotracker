export type EngineStateKind =
	| "checking"
	| "downloading"
	| "stalled"
	| "seeding"
	| "paused"
	| "completed"
	| "error"
	| "metadata";

export type TorrentMeta = { topicId: string | null; addedAt: Date | null };

export type LiveTorrent = {
	id: string;
	name: string;
	progress: number;
	size: number;
	downloadSpeed: number;
	uploadSpeed: number;
	etaSeconds: number | null;
	addedOn: number;
	savePath: string;
	stateKind: EngineStateKind;
	stateLabel: string;
	topicId: string | null;
	error: string | null;
};

/** Thrown when the rqbit engine process cannot be reached at all (down, not started, connection refused). */
export class EngineUnavailableError extends Error {
	constructor(message = "Torrent engine is unavailable") {
		super(message);
		this.name = "EngineUnavailableError";
	}
}

/** Thrown when rqbit answered but with a non-2xx HTTP status. */
export class EngineRequestError extends Error {
	status: number;

	constructor(status: number, message: string) {
		super(message);
		this.name = "EngineRequestError";
		this.status = status;
	}
}
