import type { z } from "zod";

import {
	EngineRequestError,
	EngineTimeoutError,
	EngineUnavailableError,
} from "./engine.types";
import {
	rqbitAddTorrentResponseSchema,
	type RqbitLimits,
	rqbitLimitsSchema,
	rqbitListTorrentsResponseSchema,
	type RqbitPeerStats,
	rqbitPeerStatsSchema,
	type RqbitSessionStats,
	rqbitSessionStatsSchema,
	type RqbitStats,
	rqbitStatsSchema,
	type RqbitTorrentDetails,
	rqbitTorrentDetailsSchema,
} from "./rqbit.types";

export type AddTorrentOptions = {
	outputFolder?: string;
	onlyFiles?: number[];
	listOnly?: boolean;
};

export type RqbitClient = {
	listTorrents(): Promise<RqbitTorrentDetails[]>;
	add(
		body: Uint8Array | string,
		q: AddTorrentOptions,
	): Promise<RqbitTorrentDetails>;
	pause(hash: string): Promise<void>;
	start(hash: string): Promise<void>;
	forget(hash: string): Promise<void>;
	deleteWithFiles(hash: string): Promise<void>;
	updateOnlyFiles(hash: string, files: number[]): Promise<void>;
	details(hash: string): Promise<RqbitTorrentDetails>;
	statsV1(hash: string): Promise<RqbitStats>;
	peerStats(hash: string): Promise<RqbitPeerStats>;
	/** The raw `.torrent` bytes. */
	metadata(hash: string): Promise<Uint8Array>;
	/**
	 * rqbit's response for one file, untouched (no status mapping). Only the wait for headers
	 * has a deadline; the body lasts as long as the player keeps reading or `signal` allows.
	 */
	stream(
		hash: string,
		fileIdx: number,
		init: { range?: string; method: "GET" | "HEAD"; signal?: AbortSignal },
	): Promise<Response>;
	sessionStats(): Promise<RqbitSessionStats>;
	getLimits(): Promise<RqbitLimits>;
	setLimits(limits: RqbitLimits): Promise<void>;
	ping(): Promise<boolean>;
};

/** Default per-request timeout: everything except adding and removing a torrent answers from rqbit's memory. */
export const RQBIT_REQUEST_TIMEOUT_MS = 10_000;
/** `POST /torrents` resolves a magnet's metadata from peers inside the call, which can take a while. */
export const RQBIT_ADD_TIMEOUT_MS = 60_000;
/**
 * Removing waits for the disk. rqbit drops the torrent before it deletes the files and stops
 * halfway if the caller hangs up, so giving up early leaves the files behind with no torrent.
 */
export const RQBIT_REMOVE_TIMEOUT_MS = 5 * 60_000;

export function createRqbitClient(options: {
	baseUrl: string;
	fetch?: typeof fetch;
	requestTimeoutMs?: number;
	addTimeoutMs?: number;
	removeTimeoutMs?: number;
}): RqbitClient {
	const baseUrl = options.baseUrl.replace(/\/$/, "");
	const fetchImpl = options.fetch ?? fetch;
	const requestTimeoutMs = options.requestTimeoutMs ?? RQBIT_REQUEST_TIMEOUT_MS;
	const addTimeoutMs = options.addTimeoutMs ?? RQBIT_ADD_TIMEOUT_MS;
	const removeTimeoutMs = options.removeTimeoutMs ?? RQBIT_REMOVE_TIMEOUT_MS;

	/**
	 * Runs one request (fetch plus reading its body) under a deadline. A hung-but-alive rqbit
	 * would otherwise keep every caller waiting forever: the supervisor still says "ready", poll
	 * ticks pile up and the transfer-stats mutex never releases. The deadline aborts the fetch and
	 * also wins the race on its own, so it holds even for a fetch that ignores the signal.
	 */
	async function timed<T>(
		path: string,
		timeoutMs: number,
		run: (signal: AbortSignal) => Promise<T>,
	): Promise<T> {
		const controller = new AbortController();
		let timer: ReturnType<typeof setTimeout> | undefined;
		const deadline = new Promise<never>((_, reject) => {
			timer = setTimeout(() => {
				const error = new EngineTimeoutError(
					`rqbit did not answer ${path} within ${timeoutMs} ms`,
				);
				// Reject first: aborting fails the fetch synchronously, and that failure must not
				// win the race with a less specific error.
				reject(error);
				controller.abort(error);
			}, timeoutMs);
		});
		try {
			return await Promise.race([run(controller.signal), deadline]);
		} finally {
			clearTimeout(timer);
		}
	}

	/** Fetches up to the response headers; any status counts as an answer. */
	async function connect(
		path: string,
		init: RequestInit | undefined,
		signal: AbortSignal,
	): Promise<Response> {
		try {
			return await fetchImpl(`${baseUrl}${path}`, { ...init, signal });
		} catch (error) {
			if (signal.aborted && signal.reason instanceof EngineUnavailableError) {
				throw signal.reason;
			}
			throw new EngineUnavailableError(
				error instanceof Error ? error.message : String(error),
			);
		}
	}

	async function rawRequest(
		path: string,
		init: RequestInit | undefined,
		signal: AbortSignal,
	): Promise<Response> {
		const response = await connect(path, init, signal);
		if (!response.ok) {
			const text = await response.text();
			throw new EngineRequestError(
				response.status,
				text ||
					response.statusText ||
					`rqbit request failed (${response.status})`,
			);
		}

		return response;
	}

	async function requestJson<T>(
		path: string,
		init: RequestInit | undefined,
		schema: z.ZodType<T>,
		timeoutMs = requestTimeoutMs,
	): Promise<T> {
		return timed(path, timeoutMs, async (signal) => {
			const response = await rawRequest(path, init, signal);
			const json = await response.json();
			return schema.parse(json);
		});
	}

	async function requestVoid(
		path: string,
		init?: RequestInit,
		timeoutMs = requestTimeoutMs,
	): Promise<void> {
		await timed(path, timeoutMs, async (signal) => {
			await rawRequest(path, init, signal);
		});
	}

	function torrentPath(hash: string): string {
		return `/torrents/${hash.toLowerCase()}`;
	}

	return {
		async listTorrents() {
			const data = await requestJson(
				"/torrents?with_stats=true",
				undefined,
				rqbitListTorrentsResponseSchema,
			);
			return data.torrents;
		},

		async add(body, q) {
			const params = new URLSearchParams({ overwrite: "true" });
			if (q.outputFolder !== undefined) {
				params.set("output_folder", q.outputFolder);
			}
			if (q.onlyFiles !== undefined) {
				params.set("only_files", q.onlyFiles.join(","));
			}
			if (q.listOnly) {
				params.set("list_only", "true");
			}
			if (typeof body === "string") {
				params.set("is_url", "true");
			}

			const data = await requestJson(
				`/torrents?${params.toString()}`,
				{ method: "POST", body } as RequestInit,
				rqbitAddTorrentResponseSchema,
				addTimeoutMs,
			);
			return data.details;
		},

		async pause(hash) {
			await requestVoid(`/torrents/${hash}/pause`, { method: "POST" });
		},

		async start(hash) {
			await requestVoid(`/torrents/${hash}/start`, { method: "POST" });
		},

		async forget(hash) {
			await requestVoid(
				`/torrents/${hash}/forget`,
				{ method: "POST" },
				removeTimeoutMs,
			);
		},

		async deleteWithFiles(hash) {
			await requestVoid(
				`/torrents/${hash}/delete`,
				{ method: "POST" },
				removeTimeoutMs,
			);
		},

		async updateOnlyFiles(hash, files) {
			await requestVoid(`/torrents/${hash}/update_only_files`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ only_files: files }),
			});
		},

		async details(hash) {
			return requestJson(
				torrentPath(hash),
				undefined,
				rqbitTorrentDetailsSchema,
			);
		},

		async statsV1(hash) {
			return requestJson(
				`${torrentPath(hash)}/stats/v1`,
				undefined,
				rqbitStatsSchema,
			);
		},

		async peerStats(hash) {
			return requestJson(
				`${torrentPath(hash)}/peer_stats?state=live`,
				undefined,
				rqbitPeerStatsSchema,
			);
		},

		async metadata(hash) {
			const path = `${torrentPath(hash)}/metadata`;
			return timed(path, requestTimeoutMs, async (signal) => {
				const response = await rawRequest(path, undefined, signal);
				return new Uint8Array(await response.arrayBuffer());
			});
		},

		async stream(hash, fileIdx, init) {
			const path = `${torrentPath(hash)}/stream/${fileIdx}`;
			// `timed` stops its clock once `connect` resolves, so the body is never cut off.
			return timed(path, requestTimeoutMs, (deadline) =>
				connect(
					path,
					{
						method: init.method,
						headers: init.range ? { Range: init.range } : undefined,
						// Bun otherwise drops a paused player after 5 idle minutes.
						timeout: false,
					} as RequestInit,
					init.signal ? AbortSignal.any([deadline, init.signal]) : deadline,
				),
			);
		},

		async sessionStats() {
			return requestJson("/stats", undefined, rqbitSessionStatsSchema);
		},

		async getLimits() {
			return requestJson("/torrents/limits", undefined, rqbitLimitsSchema);
		},

		async setLimits(limits) {
			await requestVoid("/torrents/limits", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(limits),
			});
		},

		async ping() {
			try {
				const response = await fetchImpl(`${baseUrl}/`);
				return response.ok;
			} catch {
				return false;
			}
		},
	};
}
