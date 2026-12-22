import { describe, expect, test } from "bun:test";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Writable } from "node:stream";

import type { TorrentDetail, TorrentFileDetail } from "../engine/engine.types";
import {
	buildPlaylist,
	createStreamHandler,
	type StreamHandlerDeps,
} from "./stream-proxy";
import {
	deriveStreamKey,
	signStream,
	STREAM_LINK_TTL_SEC,
	verifyStream,
} from "./stream-signing";

const KEY = deriveStreamKey("s".repeat(32));
const HASH = "ab".repeat(20);
const NOW = 1_800_000_000;
const BASE = "https://bt.example";

function file(
	index: number,
	name: string,
	overrides: Partial<TorrentFileDetail> = {},
): TorrentFileDetail {
	return {
		index,
		path: ["Show S01", name],
		length: 1000,
		included: true,
		progressBytes: 1000,
		playable: true,
		isSample: false,
		...overrides,
	};
}

function detail(files: TorrentFileDetail[]): TorrentDetail {
	return {
		id: HASH,
		name: "Show S01",
		savePath: "/downloads/Show S01",
		folderPresetId: null,
		totalBytes: 3000,
		progressBytes: 3000,
		uploadedBytes: 0,
		addedAt: null,
		completedAt: null,
		topicId: null,
		topicUrl: null,
		files,
	};
}

/** rqbit index 1 is a pad file, so it is missing from `files`. */
const DEFAULT_FILES = [file(0, "Show.S01E01.mkv"), file(2, "Show.S01E02.mp4")];

type OpenCall = Parameters<StreamHandlerDeps["openStream"]>;

/** Stands in for the engine's own error class, which the handler only knows through a dep. */
class FakeEngineDown extends Error {}

function setup(
	overrides: Partial<StreamHandlerDeps> & { session?: unknown } = {},
) {
	const openCalls: OpenCall[] = [];
	const detailCalls: string[] = [];
	const detailImpl = overrides.detail ?? (async () => detail(DEFAULT_FILES));
	const deps: StreamHandlerDeps = {
		getSession: async () => overrides.session ?? null,
		getKey: async () => KEY,
		openStream: async (...args) => {
			openCalls.push(args);
			return new Response("0123456789", {
				status: 206,
				headers: {
					"Content-Range": "bytes 10-19/1000",
					"Content-Length": "10",
					"Accept-Ranges": "bytes",
					"Content-Type": "text/plain",
					"X-Rqbit-Internal": "leak",
				},
			});
		},
		publicBaseUrl: BASE,
		nowSec: () => NOW,
		isEngineUnavailable: (error) => error instanceof FakeEngineDown,
		...overrides,
		// Wrapped after the overrides: torrentDetail reaches rqbit too, so every call is counted.
		detail: (hash) => {
			detailCalls.push(hash);
			return detailImpl(hash);
		},
	};
	return { handler: createStreamHandler(deps), openCalls, detailCalls };
}

class FakeRes extends Writable {
	statusCode = 200;
	readonly headers = new Map<string, string>();
	readonly chunks: Buffer[] = [];

	constructor() {
		super({
			write: (chunk, _encoding, callback) => {
				this.chunks.push(Buffer.from(chunk));
				callback();
			},
		});
	}

	setHeader(name: string, value: string | number): this {
		this.headers.set(name.toLowerCase(), String(value));
		return this;
	}

	header(name: string): string | undefined {
		return this.headers.get(name.toLowerCase());
	}

	body(): string {
		return Buffer.concat(this.chunks).toString("utf8");
	}
}

function fakeReq(
	url: string,
	opts: { method?: string; headers?: Record<string, string> } = {},
): IncomingMessage {
	return {
		url,
		method: opts.method ?? "GET",
		headers: opts.headers ?? {},
	} as unknown as IncomingMessage;
}

async function run(
	handler: ReturnType<typeof createStreamHandler>,
	url: string,
	opts: { method?: string; headers?: Record<string, string> } = {},
) {
	const res = new FakeRes();
	const handled = await handler(
		fakeReq(url, opts),
		res as unknown as ServerResponse,
	);
	return { res, handled };
}

function signed(target: number | "playlist", exp = NOW + 60): string {
	return `exp=${exp}&sig=${signStream(KEY, HASH, target, exp)}`;
}

describe("createStreamHandler", () => {
	test("ignores paths outside /api/stream/", async () => {
		const { handler, openCalls, detailCalls } = setup({
			session: { user: {} },
		});

		for (const url of ["/", "/api/streamx/a", "/media/x", "/api/auth/x"]) {
			const { handled } = await run(handler, url);
			expect(handled).toBe(false);
		}
		expect(openCalls).toHaveLength(0);
		expect(detailCalls).toHaveLength(0);
	});

	test("no session and no sig is 401", async () => {
		const { handler, openCalls, detailCalls } = setup();

		const { res, handled } = await run(handler, `/api/stream/${HASH}/0`);

		expect(handled).toBe(true);
		expect(res.statusCode).toBe(401);
		expect(openCalls).toHaveLength(0);
		expect(detailCalls).toHaveLength(0);
	});

	test("a getSession failure counts as no session", async () => {
		const { handler, openCalls, detailCalls } = setup({
			getSession: async () => {
				throw new Error("db down");
			},
		});

		const { res } = await run(handler, `/api/stream/${HASH}/0`);

		expect(res.statusCode).toBe(401);
		expect(openCalls).toHaveLength(0);
		expect(detailCalls).toHaveLength(0);
	});

	test("a forged sig is 403", async () => {
		const { handler, openCalls, detailCalls } = setup();

		const { res } = await run(
			handler,
			`/api/stream/${HASH}/0?exp=${NOW + 60}&sig=${"0".repeat(64)}`,
		);

		expect(res.statusCode).toBe(403);
		expect(openCalls).toHaveLength(0);
		expect(detailCalls).toHaveLength(0);
	});

	test("a sig without exp, or a non-numeric exp, is 403", async () => {
		const { handler, openCalls, detailCalls } = setup();
		const sig = signStream(KEY, HASH, 0, NOW + 60);

		for (const query of [`sig=${sig}`, `exp=soon&sig=${sig}`, `exp=1`]) {
			const { res } = await run(handler, `/api/stream/${HASH}/0?${query}`);
			expect(res.statusCode).toBe(403);
		}
		expect(openCalls).toHaveLength(0);
		expect(detailCalls).toHaveLength(0);
	});

	test("an expired sig is 403", async () => {
		const { handler, openCalls, detailCalls } = setup();

		const { res } = await run(
			handler,
			`/api/stream/${HASH}/0?${signed(0, NOW - 1)}`,
		);

		expect(res.statusCode).toBe(403);
		expect(openCalls).toHaveLength(0);
		expect(detailCalls).toHaveLength(0);
	});

	test("a sig for file 0 used for file 2 is 403", async () => {
		const { handler, openCalls, detailCalls } = setup();

		const { res } = await run(handler, `/api/stream/${HASH}/2?${signed(0)}`);

		expect(res.statusCode).toBe(403);
		expect(openCalls).toHaveLength(0);
		expect(detailCalls).toHaveLength(0);
	});

	test("a file sig does not open the playlist", async () => {
		const { handler, openCalls, detailCalls } = setup();

		const { res } = await run(
			handler,
			`/api/stream/${HASH}/playlist.m3u?${signed(0)}`,
		);

		expect(res.statusCode).toBe(403);
		expect(openCalls).toHaveLength(0);
		expect(detailCalls).toHaveLength(0);
	});

	test("a malformed fileIdx is 400", async () => {
		const { handler, openCalls, detailCalls } = setup({
			session: { user: {} },
		});

		for (const idx of ["1a", "-1", "1.0", "", "%20", "99999999999999999999"]) {
			const { res } = await run(handler, `/api/stream/${HASH}/${idx}`);
			expect(res.statusCode).toBe(400);
		}
		expect(openCalls).toHaveLength(0);
		expect(detailCalls).toHaveLength(0);
	});

	test("a hash that is not a v1 info hash is 400", async () => {
		const { handler, openCalls, detailCalls } = setup({
			session: { user: {} },
		});

		for (const hash of ["abc", "zz".repeat(20), `${HASH}0`, "..%2F..%2Fx"]) {
			const { res } = await run(handler, `/api/stream/${hash}/0`);
			expect(res.statusCode).toBe(400);
		}
		expect(openCalls).toHaveLength(0);
		expect(detailCalls).toHaveLength(0);
	});

	test("extra path segments are 404", async () => {
		const { handler, openCalls, detailCalls } = setup({
			session: { user: {} },
		});

		for (const url of [
			`/api/stream/${HASH}`,
			`/api/stream/${HASH}/0/x`,
			"/api/stream/",
		]) {
			const { res } = await run(handler, url);
			expect(res.statusCode).toBe(404);
		}
		expect(openCalls).toHaveLength(0);
		expect(detailCalls).toHaveLength(0);
	});

	test("a pad-file index or one past the end is 404", async () => {
		const { handler, openCalls } = setup({ session: { user: {} } });

		for (const idx of [1, 3, 100]) {
			const { res } = await run(handler, `/api/stream/${HASH}/${idx}`);
			expect(res.statusCode).toBe(404);
		}
		expect(openCalls).toHaveLength(0);
	});

	test("a file excluded from the download is 404", async () => {
		const { handler, openCalls } = setup({
			session: { user: {} },
			detail: async () =>
				detail([file(0, "a.mkv"), file(2, "b.mkv", { included: false })]),
		});
		const { res } = await run(handler, `/api/stream/${HASH}/2`);

		expect(res.statusCode).toBe(404);
		expect(openCalls).toEqual([]);
	});

	test("file and playlist responses forbid content sniffing", async () => {
		const { handler } = setup({ session: { user: {} } });
		for (const leaf of ["0", "playlist.m3u"]) {
			const { res } = await run(handler, `/api/stream/${HASH}/${leaf}`);
			expect(res.header("X-Content-Type-Options")).toBe("nosniff");
		}
	});

	test("an unknown torrent is 404", async () => {
		const { handler, openCalls } = setup({
			session: { user: {} },
			detail: async () => null,
		});

		const { res } = await run(handler, `/api/stream/${HASH}/0`);

		expect(res.statusCode).toBe(404);
		expect(openCalls).toHaveLength(0);
	});

	test("the engine being down is 503", async () => {
		const { handler, openCalls } = setup({
			session: { user: {} },
			detail: async () => {
				throw new FakeEngineDown();
			},
		});

		const { res } = await run(handler, `/api/stream/${HASH}/0`);

		expect(res.statusCode).toBe(503);
		expect(openCalls).toHaveLength(0);
	});

	test("other methods are 405", async () => {
		const { handler, openCalls, detailCalls } = setup({
			session: { user: {} },
		});

		const { res } = await run(handler, `/api/stream/${HASH}/0`, {
			method: "POST",
		});

		expect(res.statusCode).toBe(405);
		expect(openCalls).toHaveLength(0);
		expect(detailCalls).toHaveLength(0);
	});

	test("a session plus Range streams the upstream 206 through", async () => {
		const { handler, openCalls } = setup({ session: { user: {} } });

		const { res, handled } = await run(handler, `/api/stream/${HASH}/0`, {
			headers: { range: "bytes=10-" },
		});

		expect(handled).toBe(true);
		expect(openCalls).toHaveLength(1);
		const [hash, idx, init] = openCalls[0]!;
		expect([hash, idx, init.range, init.method]).toEqual([
			HASH,
			0,
			"bytes=10-",
			"GET",
		]);
		expect(init.signal).toBeInstanceOf(AbortSignal);
		expect(res.statusCode).toBe(206);
		expect(res.header("content-range")).toBe("bytes 10-19/1000");
		expect(res.header("content-length")).toBe("10");
		expect(res.header("accept-ranges")).toBe("bytes");
		expect(res.header("content-type")).toBe("video/x-matroska");
		expect(res.header("x-rqbit-internal")).toBeUndefined();
		expect(res.body()).toBe("0123456789");
	});

	test("Content-Type follows the file extension", async () => {
		const files = [
			file(0, "a.MP4"),
			file(1, "b.m4v"),
			file(2, "c.avi"),
			file(3, "d"),
		];
		const { handler } = setup({
			session: { user: {} },
			detail: async () => detail(files),
		});
		const expected = [
			"video/mp4",
			"video/mp4",
			"application/octet-stream",
			"application/octet-stream",
		];

		for (const [idx, type] of expected.entries()) {
			const { res } = await run(handler, `/api/stream/${HASH}/${idx}`);
			expect(res.header("content-type")).toBe(type);
		}
	});

	test("a valid file sig streams without a session", async () => {
		const { handler, openCalls } = setup();

		const { res } = await run(handler, `/api/stream/${HASH}/2?${signed(2)}`);

		expect(res.statusCode).toBe(206);
		expect(openCalls.map((call) => call[1])).toEqual([2]);
	});

	test("an upper-case hash is accepted and passed on in lower case", async () => {
		const { handler, openCalls } = setup({ session: { user: {} } });

		const { res } = await run(handler, `/api/stream/${HASH.toUpperCase()}/0`);

		expect(res.statusCode).toBe(206);
		expect(openCalls[0]?.[0]).toBe(HASH);
	});

	test("HEAD sends the headers only", async () => {
		let cancelled = false;
		const { handler, openCalls } = setup({
			session: { user: {} },
			openStream: async (...args) => {
				openCalls.push(args);
				const body = new ReadableStream({
					cancel() {
						cancelled = true;
					},
				});
				return new Response(body, {
					status: 200,
					headers: { "Content-Length": "1000", "Accept-Ranges": "bytes" },
				});
			},
		});

		const { res } = await run(handler, `/api/stream/${HASH}/0`, {
			method: "HEAD",
		});

		expect(openCalls[0]?.[2].method).toBe("HEAD");
		expect(res.statusCode).toBe(200);
		expect(res.header("content-length")).toBe("1000");
		expect(res.body()).toBe("");
		expect(res.writableEnded).toBe(true);
		expect(cancelled).toBe(true);
	});

	test("the client going away aborts the upstream signal", async () => {
		let signal: AbortSignal | undefined;
		let opened!: () => void;
		const openedPromise = new Promise<void>((resolve) => {
			opened = resolve;
		});
		const { handler } = setup({
			session: { user: {} },
			openStream: async (_hash, _idx, init) => {
				signal = init.signal;
				opened();
				// A body that never ends, like a long film the player is reading.
				return new Response(new ReadableStream({ pull: () => {} }), {
					status: 200,
				});
			},
		});
		const res = new FakeRes();

		const done = handler(
			fakeReq(`/api/stream/${HASH}/0`),
			res as unknown as ServerResponse,
		);
		await openedPromise;
		expect(signal?.aborted).toBe(false);
		res.destroy();

		expect(await done).toBe(true);
		expect(signal?.aborted).toBe(true);
	});

	test("the playlist with a valid playlist sig is an m3u of signed file links", async () => {
		const { handler, openCalls } = setup();

		const { res } = await run(
			handler,
			`/api/stream/${HASH}/playlist.m3u?${signed("playlist")}`,
		);

		expect(res.statusCode).toBe(200);
		expect(res.header("content-type")).toBe("audio/x-mpegurl");
		const lines = res.body().split("\r\n");
		expect(lines[0]).toBe("#EXTM3U");
		expect(lines[1]).toBe("#EXTINF:-1,Show.S01E01.mkv");
		expect(lines[3]).toBe("#EXTINF:-1,Show.S01E02.mp4");
		for (const [line, idx] of [
			[lines[2], 0],
			[lines[4], 2],
		] as const) {
			const url = new URL(line ?? "");
			expect(url.origin + url.pathname).toBe(
				`${BASE}/api/stream/${HASH}/${idx}`,
			);
			const exp = Number(url.searchParams.get("exp"));
			const sig = url.searchParams.get("sig") ?? "";
			expect(verifyStream(KEY, HASH, idx, exp, sig, NOW)).toBe("ok");
		}
		expect(openCalls).toHaveLength(0);
	});

	test("a sig-authorised playlist never outlives its own sig", async () => {
		const { handler } = setup();
		const playlistExp = NOW + 60;

		const { res } = await run(
			handler,
			`/api/stream/${HASH}/playlist.m3u?${signed("playlist", playlistExp)}`,
		);

		const urls = res
			.body()
			.split("\r\n")
			.filter((line) => line.startsWith("http"));
		expect(urls).toHaveLength(2);
		for (const line of urls) {
			expect(new URL(line).searchParams.get("exp")).toBe(String(playlistExp));
		}
	});

	test("a session-authorised playlist gets full-length file links", async () => {
		const { handler } = setup({ session: { user: {} } });

		const { res } = await run(handler, `/api/stream/${HASH}/playlist.m3u`);

		const urls = res
			.body()
			.split("\r\n")
			.filter((line) => line.startsWith("http"));
		expect(urls).toHaveLength(2);
		for (const line of urls) {
			expect(new URL(line).searchParams.get("exp")).toBe(
				String(NOW + STREAM_LINK_TTL_SEC),
			);
		}
	});

	test("the playlist downloads under the torrent's name", async () => {
		const { handler } = setup({
			detail: async () => ({
				...detail(DEFAULT_FILES),
				name: "Grey's Anatomy (2005)",
			}),
		});

		const { res } = await run(
			handler,
			`/api/stream/${HASH}/playlist.m3u?${signed("playlist")}`,
		);

		expect(res.header("content-disposition")).toBe(
			`attachment; filename="playlist.m3u"; filename*=UTF-8''Grey%27s%20Anatomy%20%282005%29.m3u`,
		);
		expect(res.header("cache-control")).toBe("no-store");
	});

	test("the playlist without auth is 401", async () => {
		const { handler, openCalls, detailCalls } = setup();

		const { res } = await run(handler, `/api/stream/${HASH}/playlist.m3u`);

		expect(res.statusCode).toBe(401);
		expect(openCalls).toHaveLength(0);
		expect(detailCalls).toHaveLength(0);
	});
});

describe("buildPlaylist", () => {
	const sign = (idx: number) => ({ exp: 42, sig: `s${idx}` });

	test("lists ready playable non-sample files in natural path order", () => {
		const files = [
			file(0, "Show.S01E10.mkv"),
			file(1, "Show.S01E2.mkv"),
			file(2, "Show.S01E1.mkv"),
			file(3, "notes.txt", { playable: false }),
			file(4, "sample.mkv", { isSample: true }),
			file(5, "Show.S01E3.mkv", { progressBytes: 10 }),
			file(6, "Show.S01E4.mkv", { included: false }),
		];

		const m3u = buildPlaylist(BASE, HASH, files, sign);

		expect(m3u).toBe(
			[
				"#EXTM3U",
				"#EXTINF:-1,Show.S01E1.mkv",
				`${BASE}/api/stream/${HASH}/2?exp=42&sig=s2`,
				"#EXTINF:-1,Show.S01E2.mkv",
				`${BASE}/api/stream/${HASH}/1?exp=42&sig=s1`,
				"#EXTINF:-1,Show.S01E10.mkv",
				`${BASE}/api/stream/${HASH}/0?exp=42&sig=s0`,
				"",
			].join("\r\n"),
		);
	});

	test("with nothing ready it lists the included playable non-sample files", () => {
		const files = [
			file(0, "b.mkv", { progressBytes: 0 }),
			file(1, "a.mkv", { progressBytes: 5 }),
			file(2, "c.mkv", { progressBytes: 0, included: false }),
			file(3, "sample.mkv", { progressBytes: 0, isSample: true }),
		];

		const m3u = buildPlaylist(BASE, HASH, files, sign);

		expect(m3u.split("\r\n").filter((l) => l.startsWith("#EXTINF"))).toEqual([
			"#EXTINF:-1,a.mkv",
			"#EXTINF:-1,b.mkv",
		]);
	});

	test("a file name cannot inject extra playlist lines", () => {
		const files = [file(0, "evil\r\nhttp://attacker/x.mkv")];

		const m3u = buildPlaylist(BASE, HASH, files, sign);

		expect(m3u.split("\r\n")).toEqual([
			"#EXTM3U",
			"#EXTINF:-1,evil  http://attacker/x.mkv",
			`${BASE}/api/stream/${HASH}/0?exp=42&sig=s0`,
			"",
		]);
	});

	test("an empty torrent gives just the header", () => {
		expect(buildPlaylist(BASE, HASH, [], sign)).toBe("#EXTM3U\r\n");
	});
});
