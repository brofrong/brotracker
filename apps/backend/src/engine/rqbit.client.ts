import type { z } from "zod";

import { EngineRequestError, EngineUnavailableError } from "./engine.types";
import {
	rqbitAddTorrentResponseSchema,
	type RqbitLimits,
	rqbitLimitsSchema,
	rqbitListTorrentsResponseSchema,
	type RqbitSessionStats,
	rqbitSessionStatsSchema,
	type RqbitTorrentDetails,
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
	sessionStats(): Promise<RqbitSessionStats>;
	getLimits(): Promise<RqbitLimits>;
	setLimits(limits: RqbitLimits): Promise<void>;
	ping(): Promise<boolean>;
};

export function createRqbitClient(options: {
	baseUrl: string;
	fetch?: typeof fetch;
}): RqbitClient {
	const baseUrl = options.baseUrl.replace(/\/$/, "");
	const fetchImpl = options.fetch ?? fetch;

	async function rawRequest(
		path: string,
		init?: RequestInit,
	): Promise<Response> {
		let response: Response;
		try {
			response = await fetchImpl(`${baseUrl}${path}`, init);
		} catch (error) {
			throw new EngineUnavailableError(
				error instanceof Error ? error.message : String(error),
			);
		}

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
	): Promise<T> {
		const response = await rawRequest(path, init);
		const json = await response.json();
		return schema.parse(json);
	}

	async function requestVoid(path: string, init?: RequestInit): Promise<void> {
		await rawRequest(path, init);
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
			await requestVoid(`/torrents/${hash}/forget`, { method: "POST" });
		},

		async deleteWithFiles(hash) {
			await requestVoid(`/torrents/${hash}/delete`, { method: "POST" });
		},

		async updateOnlyFiles(hash, files) {
			await requestVoid(`/torrents/${hash}/update_only_files`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ only_files: files }),
			});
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
