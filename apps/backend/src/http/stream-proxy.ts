import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";

import type { Engine, TorrentFileDetail } from "../engine/engine.types";
import { logger } from "../utils/logger";
import {
	INFO_HASH_V1,
	signStream,
	STREAM_LINK_TTL_SEC,
	type StreamSignature,
	type StreamTarget,
	streamUrl,
	verifyStream,
} from "./stream-signing";

const PREFIX = "/api/stream/";

/** Upstream headers a player needs for seeking; everything else from rqbit stays behind. */
const PASSED_HEADERS = ["Content-Range", "Content-Length", "Accept-Ranges"];

export type StreamHandlerDeps = {
	/** A thrown error counts as no session. */
	getSession(req: IncomingMessage): Promise<unknown | null>;
	getKey(): Promise<Uint8Array>;
	openStream: Engine["openStream"];
	detail: Engine["torrentDetail"];
	/** Public origin the playlist's file links are built on. */
	publicBaseUrl: string;
	nowSec(): number;
	/** True for "the engine is down" (answered 503); any other failure is a 502. */
	isEngineUnavailable(error: unknown): boolean;
};

function reply(res: ServerResponse, status: number, text: string): true {
	res.statusCode = status;
	res.setHeader("Content-Type", "text/plain; charset=utf-8");
	res.end(text);
	return true;
}

function contentTypeFor(path: string[]): string {
	const ext = (path.at(-1) ?? "").split(".").at(-1)?.toLowerCase();
	if (ext === "mkv") {
		return "video/x-matroska";
	}
	if (ext === "mp4" || ext === "m4v") {
		return "video/mp4";
	}
	return "application/octet-stream";
}

/** `encodeURIComponent` leaves `'()*` alone, but RFC 5987 `filename*` values may not contain them. */
function rfc5987(value: string): string {
	return encodeURIComponent(value).replace(
		/['()*]/g,
		(c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
	);
}

function isStreamable(file: TorrentFileDetail): boolean {
	return file.included && file.playable && !file.isSample;
}

/**
 * An m3u of the torrent's playable non-sample files in natural path order, each with its own
 * signed link. Only fully downloaded files are listed; when none are, every included one is,
 * since rqbit fetches the pieces a player asks for on demand.
 */
export function buildPlaylist(
	baseUrl: string,
	hash: string,
	files: TorrentFileDetail[],
	sign: (fileIdx: number) => StreamSignature,
): string {
	const candidates = files.filter(isStreamable);
	const ready = candidates.filter((file) => file.progressBytes === file.length);
	const listed = (ready.length > 0 ? ready : candidates)
		.map((file) => ({ file, key: file.path.join("/") }))
		.sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));

	let m3u = "#EXTM3U\r\n";
	for (const { file } of listed) {
		// A torrent's file names are untrusted: a line break would smuggle in an extra entry.
		const title = (file.path.at(-1) ?? "").replace(/\p{Cc}/gu, " ");
		m3u += `#EXTINF:-1,${title}\r\n`;
		m3u += `${streamUrl(baseUrl, hash, file.index, sign(file.index))}\r\n`;
	}
	return m3u;
}

type ParsedPath =
	| { ok: true; hash: string; target: StreamTarget }
	| { ok: false; status: 400 | 404 };

function parsePath(rest: string): ParsedPath {
	const segments = rest.split("/");
	if (segments.length !== 2) {
		return { ok: false, status: 404 };
	}
	const [hash = "", leaf = ""] = segments;
	if (!INFO_HASH_V1.test(hash)) {
		return { ok: false, status: 400 };
	}
	if (leaf === "playlist.m3u") {
		return { ok: true, hash: hash.toLowerCase(), target: "playlist" };
	}
	const fileIdx = /^\d+$/.test(leaf) ? Number(leaf) : Number.NaN;
	if (!Number.isSafeInteger(fileIdx)) {
		return { ok: false, status: 400 };
	}
	return { ok: true, hash: hash.toLowerCase(), target: fileIdx };
}

/**
 * `GET|HEAD /api/stream/<infoHash>/<fileIdx>` proxies rqbit's stream of one file, honouring
 * `Range`; `/api/stream/<infoHash>/playlist.m3u` returns an m3u of signed file links. Either is
 * allowed by the session cookie or by `?exp=&sig=`. Every rejection happens before rqbit is asked
 * to stream anything. Returns false for paths it does not own.
 */
export function createStreamHandler(deps: StreamHandlerDeps) {
	async function hasSession(req: IncomingMessage): Promise<boolean> {
		try {
			return (await deps.getSession(req)) != null;
		} catch {
			return false;
		}
	}

	/**
	 * How the request is allowed (a valid sig wins, with its `exp`), else the status to refuse
	 * with: 403 for a bad or expired sig, 401 for none.
	 */
	async function authorize(
		req: IncomingMessage,
		params: URLSearchParams,
		hash: string,
		target: StreamTarget,
	): Promise<{ by: "sig"; exp: number } | { by: "session" } | 401 | 403> {
		const sig = params.get("sig");
		const expRaw = params.get("exp");
		const signed = sig !== null || expRaw !== null;
		if (sig !== null && expRaw !== null && /^\d{1,15}$/.test(expRaw)) {
			const exp = Number(expRaw);
			const verdict = verifyStream(
				await deps.getKey(),
				hash,
				target,
				exp,
				sig,
				deps.nowSec(),
			);
			if (verdict === "ok") {
				return { by: "sig", exp };
			}
		}
		if (await hasSession(req)) {
			return { by: "session" };
		}
		return signed ? 403 : 401;
	}

	/** `maxExp`: a playlist opened by a sig hands out file links no longer-lived than that sig. */
	async function servePlaylist(
		res: ServerResponse,
		method: string,
		hash: string,
		files: TorrentFileDetail[],
		name: string,
		maxExp: number,
	): Promise<true> {
		const key = await deps.getKey();
		const exp = Math.min(deps.nowSec() + STREAM_LINK_TTL_SEC, maxExp);
		const body = buildPlaylist(deps.publicBaseUrl, hash, files, (fileIdx) => ({
			exp,
			sig: signStream(key, hash, fileIdx, exp),
		}));
		res.statusCode = 200;
		res.setHeader("Content-Type", "audio/x-mpegurl");
		res.setHeader("X-Content-Type-Options", "nosniff");
		res.setHeader("Content-Length", Buffer.byteLength(body));
		res.setHeader(
			"Content-Disposition",
			`attachment; filename="playlist.m3u"; filename*=UTF-8''${rfc5987(`${name}.m3u`)}`,
		);
		// The body carries signed links.
		res.setHeader("Cache-Control", "no-store");
		res.end(method === "HEAD" ? undefined : body);
		return true;
	}

	async function serveFile(
		req: IncomingMessage,
		res: ServerResponse,
		method: "GET" | "HEAD",
		hash: string,
		file: TorrentFileDetail,
	): Promise<true> {
		// Fires when the player hangs up (or once the response is done, when aborting is a no-op).
		const controller = new AbortController();
		const abort = () => controller.abort();
		res.once("close", abort);
		try {
			const range = req.headers.range;
			let upstream: Response;
			try {
				upstream = await deps.openStream(hash, file.index, {
					range: typeof range === "string" ? range : undefined,
					method,
					signal: controller.signal,
				});
			} catch (error) {
				if (controller.signal.aborted) {
					return true;
				}
				logger.warn({ err: error, hash }, "stream open failed");
				return deps.isEngineUnavailable(error)
					? reply(res, 503, "Engine unavailable")
					: reply(res, 502, "Bad gateway");
			}

			res.statusCode = upstream.status;
			// A torrent's bytes are untrusted: no browser may guess a type for them.
			res.setHeader("X-Content-Type-Options", "nosniff");
			for (const name of PASSED_HEADERS) {
				const value = upstream.headers.get(name);
				if (value !== null) {
					res.setHeader(name, value);
				}
			}
			res.setHeader(
				"Content-Type",
				upstream.ok
					? contentTypeFor(file.path)
					: (upstream.headers.get("Content-Type") ?? "text/plain"),
			);

			if (method === "HEAD" || !upstream.body) {
				await upstream.body?.cancel().catch(() => {});
				res.end();
				return true;
			}
			try {
				// Streamed chunk by chunk with backpressure; never buffered.
				await pipeline(
					Readable.fromWeb(upstream.body as NodeReadableStream<Uint8Array>),
					res,
				);
			} catch {
				// The player went away mid-file, or rqbit broke off: let go of the other side too.
				controller.abort();
			}
			return true;
		} finally {
			res.off("close", abort);
		}
	}

	return async function handleStream(
		req: IncomingMessage,
		res: ServerResponse,
	): Promise<boolean> {
		const url = new URL(req.url ?? "/", "http://localhost");
		if (!url.pathname.startsWith(PREFIX)) {
			return false;
		}
		const method = req.method ?? "GET";
		if (method !== "GET" && method !== "HEAD") {
			res.setHeader("Allow", "GET, HEAD");
			return reply(res, 405, "Method not allowed");
		}
		const parsed = parsePath(url.pathname.slice(PREFIX.length));
		if (!parsed.ok) {
			return reply(
				res,
				parsed.status,
				parsed.status === 400 ? "Bad request" : "Not found",
			);
		}
		const { hash, target } = parsed;

		try {
			const auth = await authorize(req, url.searchParams, hash, target);
			if (auth === 401) {
				return reply(res, 401, "Unauthorized");
			}
			if (auth === 403) {
				return reply(res, 403, "Forbidden");
			}

			const detail = await deps.detail(hash);
			if (!detail) {
				return reply(res, 404, "Not found");
			}
			if (target === "playlist") {
				return await servePlaylist(
					res,
					method,
					hash,
					detail.files,
					detail.name,
					auth.by === "sig" ? auth.exp : Number.POSITIVE_INFINITY,
				);
			}
			// Pad files are absent from `files`, so their indices land here too.
			const file = detail.files.find((f) => f.index === target);
			// A file left out of the download is no more servable than a missing one.
			if (!file?.included) {
				return reply(res, 404, "Not found");
			}
			return await serveFile(req, res, method, hash, file);
		} catch (error) {
			if (deps.isEngineUnavailable(error)) {
				return reply(res, 503, "Engine unavailable");
			}
			logger.warn({ err: error, hash }, "stream request failed");
			return reply(res, 502, "Bad gateway");
		}
	};
}
