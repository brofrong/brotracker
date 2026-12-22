import { describe, expect, test } from "bun:test";

import type { Context } from "../trpc/context";
import { createEngineRouter, type EngineRouterDeps } from "./engine.router";
import type { Engine } from "./engine.types";
import { EngineRequestError, EngineUnavailableError } from "./engine.types";

function notImplemented(name: string): never {
	throw new Error(`${name} not implemented in test fake`);
}

function fakeEngine(overrides: Partial<Engine> = {}): Engine {
	return {
		status: () => notImplemented("status"),
		listTorrents: () => notImplemented("listTorrents"),
		previewTorrent: () => notImplemented("previewTorrent"),
		addTorrent: () => notImplemented("addTorrent"),
		pause: () => notImplemented("pause"),
		resume: () => notImplemented("resume"),
		remove: () => notImplemented("remove"),
		torrentStats: () => notImplemented("torrentStats"),
		getTransferStats: () => notImplemented("getTransferStats"),
		getFreeSpace: () => notImplemented("getFreeSpace"),
		getLimits: () => notImplemented("getLimits"),
		setLimits: () => notImplemented("setLimits"),
		applySavedLimits: () => notImplemented("applySavedLimits"),
		torrentDetail: () => notImplemented("torrentDetail"),
		setFiles: () => notImplemented("setFiles"),
		peers: () => notImplemented("peers"),
		trackers: () => notImplemented("trackers"),
		...overrides,
	};
}

const authedContext = {
	session: { user: { id: "test-user" }, session: {} },
	locale: "ru",
} as unknown as Context;

function callerFor(engine: Engine, overrides: Partial<EngineRouterDeps> = {}) {
	const router = createEngineRouter({
		engine,
		listenPort: 6881,
		onStatusChange: () => () => {},
		addFromTracker: async () => notImplemented("addFromTracker"),
		...overrides,
	});
	return router.createCaller(authedContext);
}

describe("engineRouter", () => {
	test("list maps EngineUnavailableError to PRECONDITION_FAILED engine_unavailable", async () => {
		const engine = fakeEngine({
			listTorrents: async () => {
				throw new EngineUnavailableError();
			},
		});

		await expect(callerFor(engine).list()).rejects.toMatchObject({
			code: "PRECONDITION_FAILED",
			message: "engine_unavailable",
		});
	});

	test("list maps EngineRequestError to BAD_GATEWAY with its message", async () => {
		const engine = fakeEngine({
			listTorrents: async () => {
				throw new EngineRequestError(502, "rqbit said no");
			},
		});

		await expect(callerFor(engine).list()).rejects.toMatchObject({
			code: "BAD_GATEWAY",
			message: "rqbit said no",
		});
	});

	test("status returns engine status plus listenPort", async () => {
		const engine = fakeEngine({
			status: () => ({ state: "ready", error: null }),
		});

		const result = await callerFor(engine).status();
		expect(result).toEqual({ state: "ready", error: null, listenPort: 6881 });
	});

	test("limits.set rejects 0 as an invalid speed limit", async () => {
		const engine = fakeEngine();

		await expect(
			callerFor(engine).limits.set({ downloadBps: 0, uploadBps: null }),
		).rejects.toThrow();
	});

	test("limits.set accepts null (unlimited) and positive ints", async () => {
		const calls: unknown[] = [];
		const engine = fakeEngine({
			setLimits: async (limits) => {
				calls.push(limits);
			},
		});

		await callerFor(engine).limits.set({
			downloadBps: null,
			uploadBps: 1000,
		});

		expect(calls).toEqual([{ downloadBps: null, uploadBps: 1000 }]);
	});

	test("add maps EngineUnavailableError from addFromTracker to engine_unavailable", async () => {
		const engine = fakeEngine();

		await expect(
			callerFor(engine, {
				addFromTracker: async () => {
					throw new EngineUnavailableError();
				},
			}).add({
				torrentFileUrl: "https://rutracker.org/forum/dl.php?t=1",
				mediaType: "tv",
			}),
		).rejects.toMatchObject({
			code: "PRECONDITION_FAILED",
			message: "engine_unavailable",
		});
	});

	test("add passes topicId through to addFromTracker", async () => {
		const calls: unknown[] = [];
		const engine = fakeEngine();

		await callerFor(engine, {
			addFromTracker: async (url, kind, topicId) => {
				calls.push({ url, kind, topicId });
			},
		}).add({
			torrentFileUrl: "https://rutracker.org/forum/dl.php?t=1",
			mediaType: "tv",
			topicId: "topic-7",
		});

		expect(calls).toEqual([
			{
				url: "https://rutracker.org/forum/dl.php?t=1",
				kind: "tv",
				topicId: "topic-7",
			},
		]);
	});

	test("add defaults topicId to null when omitted", async () => {
		const calls: unknown[] = [];
		const engine = fakeEngine();

		await callerFor(engine, {
			addFromTracker: async (_url, _kind, topicId) => {
				calls.push(topicId);
			},
		}).add({
			torrentFileUrl: "https://rutracker.org/forum/dl.php?t=1",
			mediaType: "films",
		});

		expect(calls).toEqual([null]);
	});

	test("freeSpace maps EngineUnavailableError like other engine endpoints", async () => {
		const engine = fakeEngine({
			getFreeSpace: async () => {
				throw new EngineUnavailableError();
			},
		});

		await expect(callerFor(engine).freeSpace()).rejects.toMatchObject({
			code: "PRECONDITION_FAILED",
			message: "engine_unavailable",
		});
	});

	test("setFiles rejects an empty selection as BAD_REQUEST", async () => {
		await expect(
			callerFor(fakeEngine()).setFiles({ id: "abc", onlyFiles: [] }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
	});

	test("setFiles maps the engine's RangeError to BAD_REQUEST", async () => {
		const engine = fakeEngine({
			setFiles: async () => {
				throw new RangeError("invalid file index: 9");
			},
		});

		await expect(
			callerFor(engine).setFiles({ id: "abc", onlyFiles: [9] }),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: "invalid file index: 9",
		});
	});

	test("detail, peers and trackers query the engine by id", async () => {
		const engine = fakeEngine({
			torrentDetail: async () => null,
			peers: async () => [],
			trackers: async (id) => [id],
		});
		const caller = callerFor(engine);

		expect(await caller.detail({ id: "abc" })).toBeNull();
		expect(await caller.peers({ id: "abc" })).toEqual([]);
		expect(await caller.trackers({ id: "abc" })).toEqual(["abc"]);
	});
});
