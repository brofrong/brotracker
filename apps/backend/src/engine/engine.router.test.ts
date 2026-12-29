import { describe, expect, test } from "bun:test";

import {
	deriveStreamKey,
	signStream,
	STREAM_LINK_TTL_SEC,
	verifyStream,
} from "../http/stream-signing";
import type { Context } from "../trpc/context";
import { createEngineRouter, type EngineRouterDeps } from "./engine.router";
import type { Engine } from "./engine.types";
import {
	EngineRequestError,
	EngineTimeoutError,
	EngineUnavailableError,
	TorrentExistsError,
} from "./engine.types";

const HASH = "ab".repeat(20);
const STREAM_KEY = deriveStreamKey("k".repeat(32));
const NOW_SEC = 1_800_000_000;

function notImplemented(name: string): never {
	throw new Error(`${name} not implemented in test fake`);
}

function fakeEngine(overrides: Partial<Engine> = {}): Engine {
	return {
		status: () => notImplemented("status"),
		listTorrents: () => notImplemented("listTorrents"),
		previewTorrent: () => notImplemented("previewTorrent"),
		addManual: () => notImplemented("addManual"),
		freeSpaceByPreset: () => notImplemented("freeSpaceByPreset"),
		addTorrent: () => notImplemented("addTorrent"),
		pause: () => notImplemented("pause"),
		resume: () => notImplemented("resume"),
		remove: () => notImplemented("remove"),
		replace: () => notImplemented("replace"),
		getTransferStats: () => notImplemented("getTransferStats"),
		getFreeSpace: () => notImplemented("getFreeSpace"),
		getLimits: () => notImplemented("getLimits"),
		setLimits: () => notImplemented("setLimits"),
		applySavedLimits: () => notImplemented("applySavedLimits"),
		torrentDetail: () => notImplemented("torrentDetail"),
		setFiles: () => notImplemented("setFiles"),
		listTorrentFiles: () => notImplemented("listTorrentFiles"),
		excludeGoneFiles: () => notImplemented("excludeGoneFiles"),
		reopen: () => notImplemented("reopen"),
		setKept: () => notImplemented("setKept"),
		peers: () => notImplemented("peers"),
		trackers: () => notImplemented("trackers"),
		openStream: () => notImplemented("openStream"),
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
		streamLinks: {
			getKey: async () => STREAM_KEY,
			publicBaseUrl: "https://bt.example",
			nowSec: () => NOW_SEC,
		},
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
				presetId: "series",
			}),
		).rejects.toMatchObject({
			code: "PRECONDITION_FAILED",
			message: "engine_unavailable",
		});
	});

	test("add maps an unknown folder to BAD_REQUEST", async () => {
		await expect(
			callerFor(fakeEngine(), {
				addFromTracker: async () => {
					throw new RangeError("unknown preset: gone");
				},
			}).add({
				torrentFileUrl: "https://rutracker.org/forum/dl.php?t=1",
				presetId: "gone",
			}),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
	});

	test("add passes the folder and topicId to addFromTracker", async () => {
		const calls: unknown[] = [];
		const engine = fakeEngine();

		await callerFor(engine, {
			addFromTracker: async (url, target, topicId) => {
				calls.push({ url, target, topicId });
			},
		}).add({
			torrentFileUrl: "https://rutracker.org/forum/dl.php?t=1",
			presetId: "games",
			topicId: "topic-7",
		});

		expect(calls).toEqual([
			{
				url: "https://rutracker.org/forum/dl.php?t=1",
				target: { presetId: "games" },
				topicId: "topic-7",
			},
		]);
	});

	test("add defaults topicId to null when omitted", async () => {
		const calls: unknown[] = [];
		const engine = fakeEngine();

		await callerFor(engine, {
			addFromTracker: async (_url, _target, topicId) => {
				calls.push(topicId);
			},
		}).add({
			torrentFileUrl: "https://rutracker.org/forum/dl.php?t=1",
			presetId: "films",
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
			callerFor(fakeEngine()).setFiles({ id: HASH, onlyFiles: [] }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
	});

	test("setFiles maps the engine's RangeError to BAD_REQUEST", async () => {
		const engine = fakeEngine({
			setFiles: async () => {
				throw new RangeError("invalid file index: 9");
			},
		});

		await expect(
			callerFor(engine).setFiles({ id: HASH, onlyFiles: [9] }),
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

		expect(await caller.detail({ id: HASH })).toBeNull();
		expect(await caller.peers({ id: HASH })).toEqual([]);
		expect(await caller.trackers({ id: HASH })).toEqual([HASH]);
	});

	test("setFiles forwards the id and the selection to the engine", async () => {
		const calls: [string, number[]][] = [];
		const engine = fakeEngine({
			setFiles: async (id, onlyFiles) => {
				calls.push([id, onlyFiles]);
			},
		});

		expect(
			await callerFor(engine).setFiles({ id: HASH, onlyFiles: [0, 2] }),
		).toEqual({ ok: true });
		expect(calls).toEqual([[HASH, [0, 2]]]);
	});

	const magnet = { kind: "magnet", uri: "magnet:?xt=x" } as const;
	const manualAdd = {
		source: magnet,
		presetId: "films",
		subfolder: "",
		onlyFiles: null,
		paused: false,
	};

	test("preview decodes a base64 torrent file into bytes", async () => {
		const sources: unknown[] = [];
		const engine = fakeEngine({
			previewTorrent: async (source) => {
				sources.push(source);
				throw new EngineUnavailableError();
			},
		});

		await expect(
			callerFor(engine).preview({ source: { kind: "file", base64: "AQID" } }),
		).rejects.toMatchObject({ message: "engine_unavailable" });
		expect(sources).toEqual([{ kind: "bytes", bytes: Buffer.from([1, 2, 3]) }]);
	});

	test("preview maps a timeout to TIMEOUT / preview_timeout", async () => {
		const engine = fakeEngine({
			previewTorrent: async () => {
				throw new EngineTimeoutError("rqbit did not answer");
			},
		});

		await expect(
			callerFor(engine).preview({ source: magnet }),
		).rejects.toMatchObject({ code: "TIMEOUT", message: "preview_timeout" });
	});

	test("a timeout outside preview and add stays engine_unavailable", async () => {
		const engine = fakeEngine({
			listTorrents: async () => {
				throw new EngineTimeoutError("rqbit did not answer");
			},
		});

		await expect(callerFor(engine).list()).rejects.toMatchObject({
			code: "PRECONDITION_FAILED",
			message: "engine_unavailable",
		});
	});

	test("addManual maps a timeout to TIMEOUT / add_timeout", async () => {
		const engine = fakeEngine({
			addManual: async () => {
				throw new EngineTimeoutError("rqbit did not answer");
			},
		});

		await expect(callerFor(engine).addManual(manualAdd)).rejects.toMatchObject({
			code: "TIMEOUT",
			message: "add_timeout",
		});
	});

	test("delete and deleteMany remove the torrents", async () => {
		const calls: string[][] = [];
		const engine = fakeEngine({
			remove: async (hashes) => {
				calls.push(hashes);
			},
		});

		await callerFor(engine).delete({ id: HASH });
		await callerFor(engine).deleteMany({ ids: [HASH] });

		expect(calls).toEqual([[HASH], [HASH]]);
	});

	test("a stale tab asking to keep the files is refused, not obeyed halfway", async () => {
		const caller = callerFor(fakeEngine());
		const stale = { id: HASH, deleteFiles: false };

		await expect(caller.delete(stale)).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
	});

	test("preview rejects more than 10 MiB and non-magnet links", async () => {
		const caller = callerFor(fakeEngine());
		const base64 = Buffer.alloc(11 * 1024 * 1024).toString("base64");

		await expect(
			caller.preview({ source: { kind: "file", base64 } }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
		await expect(
			caller.preview({
				source: { kind: "magnet", uri: "http://example.com/a.torrent" },
			}),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
	});

	test("addManual maps an existing torrent to CONFLICT", async () => {
		const engine = fakeEngine({
			addManual: async () => {
				throw new TorrentExistsError();
			},
		});

		await expect(callerFor(engine).addManual(manualAdd)).rejects.toMatchObject({
			code: "CONFLICT",
			message: "already_added",
		});
	});

	test("addManual maps a RangeError to BAD_REQUEST", async () => {
		const engine = fakeEngine({
			addManual: async () => {
				throw new RangeError("bad subfolder");
			},
		});

		await expect(callerFor(engine).addManual(manualAdd)).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: "bad subfolder",
		});
	});

	test("torrent ids must be v1 info hashes", async () => {
		const caller = callerFor(
			fakeEngine({
				torrentDetail: () => notImplemented("torrentDetail reached"),
				pause: () => notImplemented("pause reached"),
			}),
		);

		for (const id of ["abc", "zz".repeat(20), `${HASH}0`, "../x"]) {
			await expect(caller.detail({ id })).rejects.toMatchObject({
				code: "BAD_REQUEST",
			});
			await expect(caller.pauseMany({ ids: [HASH, id] })).rejects.toMatchObject(
				{ code: "BAD_REQUEST" },
			);
		}
	});

	test("an upper-case info hash is accepted", async () => {
		const engine = fakeEngine({ torrentDetail: async () => null });

		expect(
			await callerFor(engine).detail({ id: HASH.toUpperCase() }),
		).toBeNull();
	});

	test("streamLink signs an absolute link for one file and a vlc:// twin", async () => {
		const link = await callerFor(fakeEngine()).streamLink({
			id: HASH.toUpperCase(),
			fileIdx: 3,
		});

		const exp = NOW_SEC + STREAM_LINK_TTL_SEC;
		expect(link).toEqual({
			url: `https://bt.example/api/stream/${HASH}/3?exp=${exp}&sig=${signStream(STREAM_KEY, HASH, 3, exp)}`,
			vlcUrl: `vlc://${link.url}`,
			expiresAt: exp * 1000,
		});
		const sig = new URL(link.url).searchParams.get("sig") ?? "";
		expect(verifyStream(STREAM_KEY, HASH, 3, exp, sig, NOW_SEC)).toBe("ok");
	});

	test("streamLink rejects a negative or fractional fileIdx", async () => {
		const caller = callerFor(fakeEngine());

		for (const fileIdx of [-1, 1.5]) {
			await expect(
				caller.streamLink({ id: HASH, fileIdx }),
			).rejects.toMatchObject({ code: "BAD_REQUEST" });
		}
	});

	test("playlistLink signs the playlist", async () => {
		const link = await callerFor(fakeEngine()).playlistLink({ id: HASH });

		const exp = NOW_SEC + STREAM_LINK_TTL_SEC;
		expect(link).toEqual({
			url: `https://bt.example/api/stream/${HASH}/playlist.m3u?exp=${exp}&sig=${signStream(STREAM_KEY, HASH, "playlist", exp)}`,
			expiresAt: exp * 1000,
		});
	});
});
