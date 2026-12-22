import { describe, expect, test } from "bun:test";

import {
	EngineRequestError,
	EngineTimeoutError,
	EngineUnavailableError,
} from "./engine.types";
import { createRqbitClient } from "./rqbit.client";
import type { RqbitLimits } from "./rqbit.types";

const BASE = "http://127.0.0.1:3030";
const HASH = "aa".repeat(20);

function rqbitDetailsFixture(overrides: Record<string, unknown> = {}) {
	return {
		info_hash: HASH,
		name: "Film.mkv",
		output_folder: "/downloads/films/Film",
		files: [
			{
				name: "Film.mkv",
				components: ["Film.mkv"],
				length: 1000,
				included: true,
			},
		],
		stats: {
			state: "live",
			file_progress: [500],
			error: null,
			progress_bytes: 500,
			uploaded_bytes: 0,
			total_bytes: 1000,
			finished: false,
			live: {
				download_speed: { mbps: 1.5 },
				upload_speed: { mbps: 0 },
			},
		},
		...overrides,
	};
}

/** Fake fetch that records every Request it saw and answers with canned JSON. */
function clientWith(body: unknown, init?: { status?: number }) {
	const calls: Request[] = [];
	const fetchImpl = (async (input: string, reqInit?: RequestInit) => {
		calls.push(new Request(input, reqInit));
		return new Response(JSON.stringify(body), {
			status: init?.status ?? 200,
		});
	}) as typeof fetch;

	const client = createRqbitClient({ baseUrl: BASE, fetch: fetchImpl });
	return { client, calls };
}

describe("listTorrents", () => {
	test("asks for stats and parses rqbit JSON", async () => {
		const { client, calls } = clientWith({ torrents: [rqbitDetailsFixture()] });

		const list = await client.listTorrents();

		expect(calls[0]?.url).toBe(
			"http://127.0.0.1:3030/torrents?with_stats=true",
		);
		expect(list[0]?.info_hash).toBe(HASH);
		expect(list[0]?.stats?.live?.download_speed.mbps).toBe(1.5);
	});
});

describe("add", () => {
	test("sends overwrite=true, output_folder and comma-joined only_files", async () => {
		const { client, calls } = clientWith({
			id: 1,
			details: rqbitDetailsFixture(),
			output_folder: "/downloads/films/X",
			seen_peers: null,
		});

		await client.add(new Uint8Array([1, 2]), {
			outputFolder: "/downloads/films/X",
			onlyFiles: [0, 2],
		});

		const url = new URL(calls[0]?.url ?? "");
		expect(url.pathname).toBe("/torrents");
		expect(url.searchParams.get("overwrite")).toBe("true");
		expect(url.searchParams.get("output_folder")).toBe("/downloads/films/X");
		expect(url.searchParams.get("only_files")).toBe("0,2");
		expect(url.searchParams.has("is_url")).toBe(false);
	});

	test("returns the details from the response", async () => {
		const details = rqbitDetailsFixture({ name: "Added.mkv" });
		const { client } = clientWith({
			id: 1,
			details,
			output_folder: "/downloads/films/X",
			seen_peers: null,
		});

		const added = await client.add(new Uint8Array([1, 2]), {});

		expect(added.name).toBe("Added.mkv");
	});

	test("with a magnet string sets is_url=true", async () => {
		const { client, calls } = clientWith({
			id: 2,
			details: rqbitDetailsFixture(),
			output_folder: "/downloads/films/X",
			seen_peers: null,
		});

		await client.add("magnet:?xt=urn:btih:" + HASH, {
			outputFolder: "/downloads/films/X",
		});

		const url = new URL(calls[0]?.url ?? "");
		expect(url.searchParams.get("is_url")).toBe("true");
		expect(url.searchParams.get("overwrite")).toBe("true");
	});

	test("with listOnly sets list_only=true", async () => {
		const { client, calls } = clientWith({
			id: null,
			details: rqbitDetailsFixture(),
			output_folder: "/downloads/films/X",
			seen_peers: null,
		});

		await client.add("magnet:?xt=urn:btih:" + HASH, { listOnly: true });

		const url = new URL(calls[0]?.url ?? "");
		expect(url.searchParams.get("list_only")).toBe("true");
	});
});

describe("torrent actions", () => {
	test("pause/start/forget/deleteWithFiles POST to the matching rqbit path", async () => {
		const { client, calls } = clientWith({});

		await client.pause(HASH);
		await client.start(HASH);
		await client.forget(HASH);
		await client.deleteWithFiles(HASH);

		expect(calls.map((c) => new URL(c.url).pathname)).toEqual([
			`/torrents/${HASH}/pause`,
			`/torrents/${HASH}/start`,
			`/torrents/${HASH}/forget`,
			`/torrents/${HASH}/delete`,
		]);
		expect(calls.every((c) => c.method === "POST")).toBe(true);
	});

	test("updateOnlyFiles POSTs JSON only_files", async () => {
		const { client, calls } = clientWith({});

		await client.updateOnlyFiles(HASH, [0, 2]);

		const call = calls[0];
		expect(call).toBeDefined();
		expect(new URL(call!.url).pathname).toBe(
			`/torrents/${HASH}/update_only_files`,
		);
		expect(call!.method).toBe("POST");
		expect(await call!.json()).toEqual({ only_files: [0, 2] });
	});
});

describe("sessionStats", () => {
	test("GETs /stats and parses counters and speeds", async () => {
		const { client, calls } = clientWith({
			counters: { fetched_bytes: 100, uploaded_bytes: 50 },
			download_speed: { mbps: 2 },
			upload_speed: { mbps: 1 },
		});

		const stats = await client.sessionStats();

		expect(new URL(calls[0]?.url ?? "").pathname).toBe("/stats");
		expect(stats.counters.fetched_bytes).toBe(100);
		expect(stats.download_speed.mbps).toBe(2);
	});
});

describe("limits", () => {
	test("getLimits GETs and setLimits POSTs /torrents/limits", async () => {
		const limits: RqbitLimits = { download_bps: null, upload_bps: 1048576 };
		const { client, calls } = clientWith(limits);

		const got = await client.getLimits();
		expect(new URL(calls[0]?.url ?? "").pathname).toBe("/torrents/limits");
		expect(calls[0]?.method).toBe("GET");
		expect(got).toEqual(limits);

		await client.setLimits({ download_bps: 500, upload_bps: null });
		expect(calls[1]?.method).toBe("POST");
		expect(await calls[1]?.json()).toEqual({
			download_bps: 500,
			upload_bps: null,
		});
	});
});

describe("ping", () => {
	test("resolves true on a 2xx response", async () => {
		const client = createRqbitClient({
			baseUrl: BASE,
			fetch: (async () =>
				new Response("rqbit", {
					status: 200,
				})) as unknown as typeof fetch,
		});

		expect(await client.ping()).toBe(true);
	});

	test("resolves false when the connection fails", async () => {
		const client = createRqbitClient({
			baseUrl: BASE,
			fetch: (async () => {
				throw new TypeError("fetch failed");
			}) as unknown as typeof fetch,
		});

		expect(await client.ping()).toBe(false);
	});

	test("resolves false on a non-2xx response", async () => {
		const client = createRqbitClient({
			baseUrl: BASE,
			fetch: (async () =>
				new Response("", { status: 500 })) as unknown as typeof fetch,
		});

		expect(await client.ping()).toBe(false);
	});
});

describe("error mapping", () => {
	test("connection refused becomes EngineUnavailableError", async () => {
		const client = createRqbitClient({
			baseUrl: BASE,
			fetch: (async () => {
				throw new TypeError("fetch failed");
			}) as unknown as typeof fetch,
		});

		await expect(client.listTorrents()).rejects.toBeInstanceOf(
			EngineUnavailableError,
		);
	});

	test("HTTP 400 becomes EngineRequestError with rqbit's message", async () => {
		const client = createRqbitClient({
			baseUrl: BASE,
			fetch: (async () =>
				new Response("torrent already exists", {
					status: 400,
					statusText: "Bad Request",
				})) as unknown as typeof fetch,
		});

		let caught: unknown;
		try {
			await client.listTorrents();
		} catch (error) {
			caught = error;
		}

		expect(caught).toBeInstanceOf(EngineRequestError);
		expect((caught as EngineRequestError).status).toBe(400);
		expect((caught as EngineRequestError).message).toContain(
			"torrent already exists",
		);
	});
});

describe("timeouts", () => {
	/** A fetch that never settles and ignores the abort signal: the worst case for a hung rqbit. */
	const hangingFetch = (() =>
		new Promise<Response>(() => {})) as unknown as typeof fetch;

	test("a request rqbit never answers rejects with EngineUnavailableError after the timeout", async () => {
		const client = createRqbitClient({
			baseUrl: BASE,
			fetch: hangingFetch,
			requestTimeoutMs: 20,
		});

		const startedAt = Date.now();
		await expect(client.listTorrents()).rejects.toBeInstanceOf(
			EngineUnavailableError,
		);
		expect(Date.now() - startedAt).toBeLessThan(1000);
		await expect(client.pause(HASH)).rejects.toBeInstanceOf(
			EngineUnavailableError,
		);
	});

	test("the fetch is given an abort signal that fires on timeout", async () => {
		let seen: AbortSignal | undefined;
		const client = createRqbitClient({
			baseUrl: BASE,
			fetch: ((_input: string, init?: RequestInit) => {
				seen = init?.signal ?? undefined;
				return new Promise<Response>(() => {});
			}) as unknown as typeof fetch,
			requestTimeoutMs: 20,
		});

		await expect(client.sessionStats()).rejects.toBeInstanceOf(
			EngineUnavailableError,
		);
		expect(seen?.aborted).toBe(true);
	});

	test("a body that never finishes is covered by the same deadline", async () => {
		const client = createRqbitClient({
			baseUrl: BASE,
			fetch: (async () =>
				new Response(
					new ReadableStream({ start() {} }),
				)) as unknown as typeof fetch,
			requestTimeoutMs: 20,
		});

		await expect(client.listTorrents()).rejects.toBeInstanceOf(
			EngineUnavailableError,
		);
	});

	test("both the default and the add deadline reject with EngineTimeoutError", async () => {
		const client = createRqbitClient({
			baseUrl: BASE,
			fetch: hangingFetch,
			requestTimeoutMs: 10,
			addTimeoutMs: 10,
		});

		await expect(client.listTorrents()).rejects.toBeInstanceOf(
			EngineTimeoutError,
		);
		await expect(
			client.add("magnet:?xt=urn:btih:" + HASH, { listOnly: true }),
		).rejects.toBeInstanceOf(EngineTimeoutError);
	});

	test("adding a torrent uses the longer add timeout", async () => {
		let resolveAdd!: (response: Response) => void;
		const client = createRqbitClient({
			baseUrl: BASE,
			fetch: (() =>
				new Promise<Response>((resolve) => {
					resolveAdd = resolve;
				})) as unknown as typeof fetch,
			requestTimeoutMs: 10,
			addTimeoutMs: 1000,
		});

		const add = client.add("magnet:?xt=urn:btih:" + HASH, {});
		// Past the default timeout but well inside the add timeout: still pending, then answered.
		await new Promise((resolve) => setTimeout(resolve, 40));
		resolveAdd(
			new Response(
				JSON.stringify({
					id: 1,
					details: rqbitDetailsFixture(),
					output_folder: "/downloads/films",
				}),
			),
		);

		expect((await add).info_hash).toBe(HASH);
	});

	test("adding a torrent still times out once the add timeout passes", async () => {
		const client = createRqbitClient({
			baseUrl: BASE,
			fetch: hangingFetch,
			requestTimeoutMs: 10_000,
			addTimeoutMs: 20,
		});

		await expect(
			client.add("magnet:?xt=urn:btih:" + HASH, {}),
		).rejects.toBeInstanceOf(EngineUnavailableError);
	});
});

describe("removing a torrent", () => {
	const removals = [
		["deleteWithFiles", "delete"],
		["forget", "forget"],
	] as const;

	// rqbit drops the torrent first and the files after it, and gives up on the files when the
	// caller hangs up. On a busy disk that takes longer than an ordinary request.
	for (const [method, path] of removals) {
		test(`${method} outlives the default timeout`, async () => {
			let answer!: (response: Response) => void;
			let signal: AbortSignal | null | undefined;
			let url = "";
			const client = createRqbitClient({
				baseUrl: BASE,
				fetch: ((input: string, init?: RequestInit) => {
					url = input;
					signal = init?.signal;
					return new Promise<Response>((resolve) => {
						answer = resolve;
					});
				}) as unknown as typeof fetch,
				requestTimeoutMs: 10,
				removeTimeoutMs: 1000,
			});

			const removal = client[method](HASH);
			await new Promise((resolve) => setTimeout(resolve, 40));
			expect(signal?.aborted).toBe(false);
			answer(new Response("{}"));

			await removal;
			expect(url).toBe(`${BASE}/torrents/${HASH}/${path}`);
		});

		test(`${method} still times out once the remove timeout passes`, async () => {
			const client = createRqbitClient({
				baseUrl: BASE,
				fetch: (() => new Promise(() => {})) as unknown as typeof fetch,
				requestTimeoutMs: 10_000,
				removeTimeoutMs: 20,
			});

			await expect(client[method](HASH)).rejects.toBeInstanceOf(
				EngineTimeoutError,
			);
		});
	}
});

describe("torrent reads", () => {
	test("details GETs the lowercased hash and keeps file attributes", async () => {
		const { client, calls } = clientWith(
			rqbitDetailsFixture({
				files: [
					{
						name: "1024",
						components: [".pad", "1024"],
						length: 1024,
						included: true,
						attributes: { padding: true },
					},
				],
			}),
		);

		const details = await client.details("ABC");

		expect(new URL(calls[0]?.url ?? "").pathname).toBe("/torrents/abc");
		expect(details.files?.[0]?.attributes).toEqual({ padding: true });
	});

	test("statsV1 GETs /torrents/{hash}/stats/v1", async () => {
		const { client, calls } = clientWith(rqbitDetailsFixture().stats);

		const stats = await client.statsV1("ABC");

		expect(new URL(calls[0]?.url ?? "").pathname).toBe(
			"/torrents/abc/stats/v1",
		);
		expect(stats.file_progress).toEqual([500]);
	});

	test("peerStats asks for live peers only", async () => {
		const { client, calls } = clientWith({ peers: {} });

		await client.peerStats("ABC");

		const url = new URL(calls[0]?.url ?? "");
		expect(url.pathname + url.search).toBe(
			"/torrents/abc/peer_stats?state=live",
		);
	});

	test("metadata returns the raw bytes", async () => {
		const { client, calls } = clientWith("x");

		const bytes = await client.metadata("ABC");

		expect(new URL(calls[0]?.url ?? "").pathname).toBe(
			"/torrents/abc/metadata",
		);
		expect(new TextDecoder().decode(bytes)).toBe('"x"');
	});
});

describe("stream", () => {
	/** A fetch that records the init it was given and answers with `response`. */
	function streamClient(response: Response, requestTimeoutMs?: number) {
		const calls: Array<{ url: string; init: RequestInit }> = [];
		const client = createRqbitClient({
			baseUrl: BASE,
			requestTimeoutMs,
			fetch: (async (url: string, init: RequestInit) => {
				calls.push({ url, init });
				return response;
			}) as unknown as typeof fetch,
		});
		return { client, calls };
	}

	test("forwards Range and returns the response untouched", async () => {
		const upstream = new Response("partial", { status: 206 });
		const { client, calls } = streamClient(upstream);

		const response = await client.stream("ABC", 2, {
			range: "bytes=0-",
			method: "GET",
		});

		expect(response).toBe(upstream);
		expect(calls[0]?.url).toBe(`${BASE}/torrents/abc/stream/2`);
		expect(new Headers(calls[0]?.init.headers).get("Range")).toBe("bytes=0-");
		expect(calls[0]?.init.method).toBe("GET");
	});

	test("passes error statuses through without mapping", async () => {
		const { client } = streamClient(new Response("nope", { status: 416 }));

		const response = await client.stream("abc", 0, { method: "HEAD" });

		expect(response.status).toBe(416);
	});

	test("times out only while waiting for headers", async () => {
		const { client, calls } = streamClient(new Response("body"), 20);

		await client.stream("abc", 0, { method: "GET" });
		await new Promise((resolve) => setTimeout(resolve, 40));

		expect(calls[0]?.init.signal?.aborted).toBe(false);
		// Bun would otherwise drop a paused player's connection after 5 idle minutes.
		expect((calls[0]?.init as { timeout?: boolean }).timeout).toBe(false);
	});

	test("rejects with EngineUnavailableError when headers never arrive", async () => {
		const client = createRqbitClient({
			baseUrl: BASE,
			requestTimeoutMs: 20,
			fetch: (() => new Promise<Response>(() => {})) as unknown as typeof fetch,
		});

		await expect(
			client.stream("abc", 0, { method: "GET" }),
		).rejects.toBeInstanceOf(EngineUnavailableError);
	});

	test("the caller's signal still aborts the fetch after headers", async () => {
		const { client, calls } = streamClient(new Response("body"));
		const caller = new AbortController();

		await client.stream("abc", 0, { method: "GET", signal: caller.signal });
		caller.abort();

		expect(calls[0]?.init.signal?.aborted).toBe(true);
	});
});
