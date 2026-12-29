import type { PresetKind } from "../settings/downloads-config";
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
	/** Uploaded since rqbit started this torrent; restarts from 0 with it. */
	sessionUploadedBytes: number;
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
};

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
	target:
		| { presetKind: PresetKind }
		| { presetId: string }
		| { outputFolder: string }; // outputFolder is absolute, used by watch replace
	topicId: string | null;
	onlyFiles?: number[];
	paused?: boolean;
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
	/** The topic's page on its tracker. */
	topicUrl: string | null;
	files: TorrentFileDetail[];
};

/** A torrent's files as they should be on disk. */
export type TorrentFiles = {
	id: string;
	name: string;
	topicId: string | null;
	folder: string;
	/** rqbit's own state: `initializing` covers both the hash check and the wait for it. */
	state: "initializing" | "live" | "paused" | "error";
	isKept: boolean;
	/** It was fully downloaded at some point. */
	isCompleted: boolean;
	files: {
		index: number;
		/** Absolute. */
		path: string;
		length: number;
		included: boolean;
		isDone: boolean;
		playable: boolean;
		isSample: boolean;
	}[];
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
	/** Removes torrents together with their files, except files another torrent also has. */
	remove(hashes: string[]): Promise<void>;
	/**
	 * Puts a newer version of a torrent into the same folder. Files both versions
	 * have stay for the hash check; what only the old one had is deleted.
	 */
	replace(
		hash: string,
		input: { source: TorrentSource; topicId: string | null },
	): Promise<{ infoHash: string }>;
	getTransferStats(): Promise<TransferStats>;
	getFreeSpace(dir?: string): Promise<number | null>;
	getLimits(): Promise<SpeedLimits>;
	setLimits(l: SpeedLimits): Promise<void>;
	applySavedLimits(): Promise<void>;
	/** `null` when rqbit does not know the torrent. */
	torrentDetail(hash: string): Promise<TorrentDetail | null>;
	setFiles(hash: string, onlyFiles: number[]): Promise<void>;
	/** Every torrent with all its files; one rqbit request per torrent. */
	listTorrentFiles(): Promise<TorrentFiles[]>;
	/**
	 * Files deleted outside brotracker: not downloaded again, not even by a newer version of
	 * the torrent. At least one file has to remain.
	 */
	excludeGoneFiles(hash: string, paths: string[]): Promise<void>;
	/**
	 * Adds the torrent again in its place. rqbit keeps deleted files open, and their space
	 * taken, until then. The hashes of the remaining files are checked again.
	 */
	reopen(hash: string): Promise<void>;
	setKept(hash: string, isKept: boolean): Promise<void>;
	peers(hash: string): Promise<PeerInfo[]>;
	trackers(hash: string): Promise<string[]>;
	/** rqbit's raw stream response for one file; the body lasts until the reader stops or `signal` aborts. */
	openStream(
		hash: string,
		fileIdx: number,
		init: { range?: string; method: "GET" | "HEAD"; signal?: AbortSignal },
	): Promise<Response>;
};
