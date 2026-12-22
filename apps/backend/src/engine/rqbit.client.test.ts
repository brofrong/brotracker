import { describe, expect, test } from "bun:test";

import { EngineRequestError, EngineUnavailableError } from "./engine.types";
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
