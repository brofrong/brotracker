import type { PresetKind } from "../settings/downloads-config";
import type { RqbitStats } from "./rqbit.types";
import type { EngineStatus } from "./supervisor";

export type EngineStateKind =
	| "checking"
	| "downloading"
	| "stalled"
	| "seeding"
	| "paused"
	| "completed"
	| "error"
	| "metadata";

export type TorrentMeta = {
	topicId: string | null;
	addedAt: Date | null;
	folderPresetId: string | null;
};

export type LiveTorrent = {
	id: string;
	name: string;
	progress: number;
	size: number;
	downloadedBytes: number;
	downloadSpeed: number;
	uploadSpeed: number;
	etaSeconds: number | null;
	addedOn: number;
	savePath: string;
	stateKind: EngineStateKind;
	stateLabel: string;
	topicId: string | null;
	error: string | null;
	folderPresetId: string | null;
	tracker: "rutracker" | "kinozal" | null;
};

/** A v1 (SHA-1, 40 hex chars) info hash: the only torrent id ever put into an rqbit URL. */
export const INFO_HASH_V1 = /^[0-9a-fA-F]{40}$/;

/** Thrown when the rqbit engine process cannot be reached at all (down, not started, connection refused). */
export class EngineUnavailableError extends Error {
	constructor(message = "Torrent engine is unavailable") {
		super(message);
		this.name = "EngineUnavailableError";
	}
}

/** Thrown when rqbit did not answer within the request's deadline. */
export class EngineTimeoutError extends EngineUnavailableError {
	constructor(message: string) {
		super(message);
		this.name = "EngineTimeoutError";
	}
}

/** Thrown when a manual add targets a torrent the engine already has. */
export class TorrentExistsError extends Error {
	constructor(message = "Torrent is already added") {
		super(message);
		this.name = "TorrentExistsError";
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

export type TorrentSource =
	{ kind: "bytes"; bytes: Uint8Array } | { kind: "magnet"; uri: string };

export type TorrentPreview = {
	infoHash: string;
	name: string;
	isMultiFile: boolean;
	totalBytes: number;
	/** Pad files are left out, so indices may have gaps. */
	files: {
		index: number;
		path: string[];
		length: number;
		playable: boolean;
		isSample: boolean;
	}[];
	alreadyAdded: boolean;
};

export type ManualAddInput = {
	source: TorrentSource;
	presetId: string;
	/** Relative to the preset folder; `""` keeps the default placement. */
	subfolder: string;
	/** rqbit file indices; `null` takes every file. */
	onlyFiles: number[] | null;
	paused: boolean;
};

export type AddTorrentInput = {
	source: TorrentSource;
	target: { presetKind: PresetKind } | { outputFolder: string }; // outputFolder is absolute, used by migration and watch replace
	topicId: string | null;
	onlyFiles?: number[];
	paused?: boolean;
	addedAt?: Date;
};

export type TorrentFileDetail = {
	/** rqbit's own file index; pad files leave gaps. */
	index: number;
	path: string[];
	length: number;
	included: boolean;
	progressBytes: number;
	playable: boolean;
	isSample: boolean;
};

export type TorrentDetail = {
	id: string;
	name: string;
	savePath: string;
	folderPresetId: string | null;
	totalBytes: number;
	progressBytes: number;
	uploadedBytes: number;
	addedAt: Date | null;
	completedAt: Date | null;
	topicId: string | null;
	files: TorrentFileDetail[];
};

export type PeerInfo = {
	address: string;
	client: string | null;
	connKind: string | null;
	downloadedBytes: number;
	uploadedBytes: number;
};

export type TransferStats = {
	downloadedBytes: number;
	uploadedBytes: number;
	downloadSpeed: number;
	uploadSpeed: number;
	freeSpaceBytes: number | null;
};

export type SpeedLimits = {
	downloadBps: number | null;
	uploadBps: number | null;
};

export type Engine = {
	status(): EngineStatus;
	listTorrents(): Promise<LiveTorrent[]>;
	previewTorrent(source: TorrentSource): Promise<TorrentPreview>;
	addTorrent(input: AddTorrentInput): Promise<{ infoHash: string }>;
	addManual(input: ManualAddInput): Promise<{ infoHash: string }>;
	freeSpaceByPreset(): Promise<
		{ presetId: string; freeBytes: number | null }[]
	>;
	pause(hashes: string[] | "all"): Promise<void>;
	resume(hashes: string[] | "all"): Promise<void>;
	remove(hashes: string[], opts: { deleteFiles: boolean }): Promise<void>;
	torrentStats(hash: string): Promise<{
		state: RqbitStats["state"];
		progressBytes: number;
		totalBytes: number;
		finished: boolean;
	} | null>;
	getTransferStats(): Promise<TransferStats>;
	getFreeSpace(dir?: string): Promise<number | null>;
	getLimits(): Promise<SpeedLimits>;
	setLimits(l: SpeedLimits): Promise<void>;
	applySavedLimits(): Promise<void>;
	/** `null` when rqbit does not know the torrent. */
	torrentDetail(hash: string): Promise<TorrentDetail | null>;
	setFiles(hash: string, onlyFiles: number[]): Promise<void>;
	peers(hash: string): Promise<PeerInfo[]>;
	trackers(hash: string): Promise<string[]>;
	/** rqbit's raw stream response for one file; the body lasts until the reader stops or `signal` aborts. */
	openStream(
		hash: string,
		fileIdx: number,
		init: { range?: string; method: "GET" | "HEAD"; signal?: AbortSignal },
	): Promise<Response>;
};
