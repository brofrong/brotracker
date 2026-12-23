import EventEmitter, { on } from "node:events";

import { TRPCError } from "@trpc/server";
import { z } from "zod";

import {
	INFO_HASH_V1,
	signedStreamUrl,
	type StreamTarget,
} from "../http/stream-signing";
import { protectedProcedure, router } from "../trpc";
import { env } from "../utils/env";
import {
	AddFromTrackerGatewayError,
	AddFromTrackerPreconditionError,
	type AddTarget,
} from "./add-from-tracker";
import { iterateTorrentUpdates, refreshTorrentUpdates } from "./engine.poller";
import type { Engine, TorrentSource } from "./engine.types";
import {
	EngineRequestError,
	EngineTimeoutError,
	EngineUnavailableError,
	TorrentExistsError,
} from "./engine.types";
import { addFromTracker, engine, getStreamKey, onEngineStatus } from "./index";
import type { EngineStatus } from "./supervisor";

/** The id ends up in rqbit URL paths, so only a v1 info hash gets through. */
const infoHashSchema = z.string().regex(INFO_HASH_V1);

const torrentIdInput = z.object({
	id: infoHashSchema,
});

const bulkTorrentIdsInput = z.object({
	ids: z.array(infoHashSchema).min(1),
});

const deleteInput = torrentIdInput.extend({
	deleteFiles: z.boolean().default(false),
});

const bulkDeleteInput = bulkTorrentIdsInput.extend({
	deleteFiles: z.boolean().default(false),
});

/** Positive int, or `null` for "unlimited"; 0 is rejected (not a valid speed limit). */
const speedLimitValueSchema = z.number().int().positive().nullable();

const limitsSetInput = z.object({
	downloadBps: speedLimitValueSchema,
	uploadBps: speedLimitValueSchema,
});

const streamLinkInput = torrentIdInput.extend({
	fileIdx: z.number().int().nonnegative(),
});

const setFilesInput = torrentIdInput.extend({
	onlyFiles: z.array(z.number().int().nonnegative()).min(1),
});

/** A `.torrent` file is tiny; this only stops someone uploading a video by mistake. */
const MAX_TORRENT_FILE_BYTES = 10 * 1024 * 1024;

const torrentSourceInput = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("file"),
		base64: z
			.string()
			.min(1)
			.refine(
				(value) => Buffer.byteLength(value, "base64") <= MAX_TORRENT_FILE_BYTES,
				{ message: "torrent_file_too_large" },
			),
	}),
	z.object({
		kind: z.literal("magnet"),
		// rqbit would fetch any URL given to it, so only magnets get through.
		uri: z.string().startsWith("magnet:"),
	}),
]);

function toTorrentSource(
	source: z.infer<typeof torrentSourceInput>,
): TorrentSource {
	return source.kind === "file"
		? { kind: "bytes", bytes: Buffer.from(source.base64, "base64") }
		: source;
}

const previewInput = z.object({ source: torrentSourceInput });

const addManualInput = z.object({
	source: torrentSourceInput,
	presetId: z.string().min(1),
	subfolder: z.string(),
	onlyFiles: z.array(z.number().int().nonnegative()).min(1).nullable(),
	paused: z.boolean(),
});

const addInput = z.object({
	torrentFileUrl: z.string().url(),
	presetId: z.string().min(1),
	topicId: z.string().min(1).optional(),
});

/** Maps engine-down/engine-request failures to their tRPC codes; rethrows anything else as-is. */
function mapEngineError(error: unknown): never {
	if (error instanceof EngineUnavailableError) {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "engine_unavailable",
		});
	}
	if (error instanceof EngineRequestError) {
		throw new TRPCError({
			code: "BAD_GATEWAY",
			message: error.message,
		});
	}
	throw error;
}

export type EngineRouterDeps = {
	engine: Engine;
	listenPort: number;
	onStatusChange: (cb: (status: EngineStatus) => void) => () => void;
	addFromTracker: (
		torrentFileUrl: string,
		target: AddTarget,
		topicId: string | null,
	) => Promise<void>;
	streamLinks: {
		getKey: () => Promise<Uint8Array>;
		/** Public origin the links are built on (`BETTER_AUTH_URL`). */
		publicBaseUrl: string;
		nowSec: () => number;
	};
};

export function createEngineRouter(deps: EngineRouterDeps) {
	/** `expiresAt` is unix milliseconds. */
	async function signLink(id: string, target: StreamTarget) {
		const { url, exp } = signedStreamUrl(
			await deps.streamLinks.getKey(),
			deps.streamLinks.publicBaseUrl,
			id.toLowerCase(),
			target,
			deps.streamLinks.nowSec(),
		);
		return { url, expiresAt: exp * 1000 };
	}

	return router({
		status: protectedProcedure.query(() => ({
			...deps.engine.status(),
			listenPort: deps.listenPort,
		})),

		statusUpdates: protectedProcedure.subscription(async function* (opts) {
			const emitter = new EventEmitter();
			const unsubscribe = deps.onStatusChange((status) => {
				emitter.emit("status", status);
			});

			try {
				yield { ...deps.engine.status(), listenPort: deps.listenPort };
				const iterable = on(emitter, "status", { signal: opts.signal });
				for await (const [status] of iterable) {
					yield {
						...(status as EngineStatus),
						listenPort: deps.listenPort,
					};
				}
			} finally {
				unsubscribe();
			}
		}),

		list: protectedProcedure.query(async () => {
			try {
				return await deps.engine.listTorrents();
			} catch (error) {
				mapEngineError(error);
			}
		}),

		listUpdates: protectedProcedure.subscription(async function* (opts) {
			for await (const torrents of iterateTorrentUpdates(opts.signal)) {
				yield torrents;
			}
		}),

		freeSpace: protectedProcedure.query(async () => {
			try {
				const freeSpaceOnDisk = await deps.engine.getFreeSpace();
				return { freeSpaceOnDisk };
			} catch (error) {
				mapEngineError(error);
			}
		}),

		pause: protectedProcedure
			.input(torrentIdInput)
			.mutation(async ({ input }) => {
				try {
					await deps.engine.pause([input.id]);
				} catch (error) {
					mapEngineError(error);
				}
				await refreshTorrentUpdates();
				return { ok: true as const };
			}),

		pauseAll: protectedProcedure.mutation(async () => {
			try {
				await deps.engine.pause("all");
			} catch (error) {
				mapEngineError(error);
			}
			await refreshTorrentUpdates();
			return { ok: true as const };
		}),

		pauseMany: protectedProcedure
			.input(bulkTorrentIdsInput)
			.mutation(async ({ input }) => {
				try {
					await deps.engine.pause(input.ids);
				} catch (error) {
					mapEngineError(error);
				}
				await refreshTorrentUpdates();
				return { ok: true as const };
			}),

		resume: protectedProcedure
			.input(torrentIdInput)
			.mutation(async ({ input }) => {
				try {
					await deps.engine.resume([input.id]);
				} catch (error) {
					mapEngineError(error);
				}
				await refreshTorrentUpdates();
				return { ok: true as const };
			}),

		resumeAll: protectedProcedure.mutation(async () => {
			try {
				await deps.engine.resume("all");
			} catch (error) {
				mapEngineError(error);
			}
			await refreshTorrentUpdates();
			return { ok: true as const };
		}),

		resumeMany: protectedProcedure
			.input(bulkTorrentIdsInput)
			.mutation(async ({ input }) => {
				try {
					await deps.engine.resume(input.ids);
				} catch (error) {
					mapEngineError(error);
				}
				await refreshTorrentUpdates();
				return { ok: true as const };
			}),

		delete: protectedProcedure
			.input(deleteInput)
			.mutation(async ({ input }) => {
				try {
					await deps.engine.remove([input.id], {
						deleteFiles: input.deleteFiles,
					});
				} catch (error) {
					mapEngineError(error);
				}
				await refreshTorrentUpdates();
				return { ok: true as const };
			}),

		deleteMany: protectedProcedure
			.input(bulkDeleteInput)
			.mutation(async ({ input }) => {
				try {
					await deps.engine.remove(input.ids, {
						deleteFiles: input.deleteFiles,
					});
				} catch (error) {
					mapEngineError(error);
				}
				await refreshTorrentUpdates();
				return { ok: true as const };
			}),

		detail: protectedProcedure
			.input(torrentIdInput)
			.query(async ({ input }) => {
				try {
					return await deps.engine.torrentDetail(input.id);
				} catch (error) {
					mapEngineError(error);
				}
			}),

		peers: protectedProcedure.input(torrentIdInput).query(async ({ input }) => {
			try {
				return await deps.engine.peers(input.id);
			} catch (error) {
				mapEngineError(error);
			}
		}),

		trackers: protectedProcedure
			.input(torrentIdInput)
			.query(async ({ input }) => {
				try {
					return await deps.engine.trackers(input.id);
				} catch (error) {
					mapEngineError(error);
				}
			}),

		setFiles: protectedProcedure
			.input(setFilesInput)
			.mutation(async ({ input }) => {
				try {
					await deps.engine.setFiles(input.id, input.onlyFiles);
				} catch (error) {
					// A pad file or an index past the end: the caller's mistake.
					if (error instanceof RangeError) {
						throw new TRPCError({
							code: "BAD_REQUEST",
							message: error.message,
						});
					}
					mapEngineError(error);
				}
				await refreshTorrentUpdates();
				return { ok: true as const };
			}),

		preview: protectedProcedure
			.input(previewInput)
			.mutation(async ({ input }) => {
				try {
					return await deps.engine.previewTorrent(
						toTorrentSource(input.source),
					);
				} catch (error) {
					// Usually a magnet nobody seeds: the engine itself is fine.
					if (error instanceof EngineTimeoutError) {
						throw new TRPCError({
							code: "TIMEOUT",
							message: "preview_timeout",
						});
					}
					mapEngineError(error);
				}
			}),

		addManual: protectedProcedure
			.input(addManualInput)
			.mutation(async ({ input }) => {
				let added: { infoHash: string };
				try {
					added = await deps.engine.addManual({
						...input,
						source: toTorrentSource(input.source),
					});
				} catch (error) {
					if (error instanceof TorrentExistsError) {
						throw new TRPCError({
							code: "CONFLICT",
							message: "already_added",
						});
					}
					// Slow rather than down: rqbit may still finish adding it.
					if (error instanceof EngineTimeoutError) {
						throw new TRPCError({ code: "TIMEOUT", message: "add_timeout" });
					}
					if (error instanceof RangeError) {
						throw new TRPCError({
							code: "BAD_REQUEST",
							message: error.message,
						});
					}
					mapEngineError(error);
				}
				await refreshTorrentUpdates();
				return added;
			}),

		streamLink: protectedProcedure
			.input(streamLinkInput)
			.query(async ({ input }) => {
				const { url, expiresAt } = await signLink(input.id, input.fileIdx);
				return { url, vlcUrl: `vlc://${url}`, expiresAt };
			}),

		playlistLink: protectedProcedure
			.input(torrentIdInput)
			.query(({ input }) => signLink(input.id, "playlist")),

		freeSpaceByPreset: protectedProcedure.query(async () => {
			try {
				return await deps.engine.freeSpaceByPreset();
			} catch (error) {
				mapEngineError(error);
			}
		}),

		add: protectedProcedure.input(addInput).mutation(async ({ input }) => {
			try {
				await deps.addFromTracker(
					input.torrentFileUrl,
					{ presetId: input.presetId },
					input.topicId ?? null,
				);
			} catch (error) {
				if (error instanceof AddFromTrackerPreconditionError) {
					throw new TRPCError({
						code: "PRECONDITION_FAILED",
						message: error.message,
					});
				}
				if (error instanceof AddFromTrackerGatewayError) {
					throw new TRPCError({
						code: "BAD_GATEWAY",
						message: error.message,
					});
				}
				if (error instanceof RangeError) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: error.message,
					});
				}
				mapEngineError(error);
			}

			await refreshTorrentUpdates();
			return { ok: true as const };
		}),

		limits: router({
			get: protectedProcedure.query(async () => {
				try {
					return await deps.engine.getLimits();
				} catch (error) {
					mapEngineError(error);
				}
			}),

			set: protectedProcedure
				.input(limitsSetInput)
				.mutation(async ({ input }) => {
					try {
						await deps.engine.setLimits(input);
					} catch (error) {
						mapEngineError(error);
					}
					return { ok: true as const };
				}),
		}),
	});
}

export const engineRouter = createEngineRouter({
	engine,
	listenPort: env.RQBIT_LISTEN_PORT,
	onStatusChange: onEngineStatus,
	addFromTracker,
	streamLinks: {
		getKey: getStreamKey,
		publicBaseUrl: env.BETTER_AUTH_URL,
		nowSec: () => Math.floor(Date.now() / 1000),
	},
});
