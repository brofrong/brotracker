import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { engine } from "../engine";
import {
	EngineRequestError,
	EngineUnavailableError,
} from "../engine/engine.types";
import { INFO_HASH_V1 } from "../http/stream-signing";
import { plexOptionsSchema, toPlexPublic } from "../settings/plex-config";
import { plexSettings } from "../settings/provider-config.live";
import { protectedProcedure, router } from "../trpc";
import { logger } from "../utils/logger";
import { applyPlexSettings, cleanup, plexConnection } from "./index";
import { PlexError } from "./plex.types";

const hashSchema = z.string().regex(INFO_HASH_V1);

/** Messages the client translates; anything else would show internals. */
async function mapErrors<T>(action: () => Promise<T>): Promise<T> {
	try {
		return await action();
	} catch (error) {
		if (error instanceof PlexError) {
			const isSetup =
				error.message === "not_signed_in" || error.message === "no_server_url";
			throw new TRPCError({
				code: isSetup ? "PRECONDITION_FAILED" : "BAD_GATEWAY",
				message: isSetup
					? error.message
					: error.status === 401
						? "plex_unauthorized"
						: "plex_unavailable",
				cause: error,
			});
		}
		if (error instanceof EngineUnavailableError) {
			throw new TRPCError({
				code: "PRECONDITION_FAILED",
				message: "engine_unavailable",
			});
		}
		if (error instanceof EngineRequestError) {
			throw new TRPCError({ code: "BAD_GATEWAY", message: error.message });
		}
		throw error;
	}
}

export const plexRouter = router({
	settings: router({
		get: protectedProcedure.query(async () =>
			toPlexPublic(await plexSettings.load()),
		),

		set: protectedProcedure
			.input(plexOptionsSchema)
			.mutation(async ({ input }) => {
				const saved = await plexSettings.saveOptions(input);
				applyPlexSettings();
				return toPlexPublic(saved);
			}),

		test: protectedProcedure.mutation(() =>
			mapErrors(async () => {
				await plexConnection.test();
				return { ok: true as const };
			}),
		),
	}),

	startSignIn: protectedProcedure.mutation(() =>
		mapErrors(() => plexConnection.startSignIn()),
	),

	finishSignIn: protectedProcedure
		.input(z.object({ pinId: z.number().int().positive() }))
		.mutation(({ input }) =>
			mapErrors(async () => {
				const isSignedIn = await plexConnection.finishSignIn(input.pinId);
				if (isSignedIn) applyPlexSettings();
				return { isSignedIn };
			}),
		),

	signOut: protectedProcedure.mutation(async () =>
		toPlexPublic(await plexConnection.signOut()),
	),

	/** Never fails: without Plex the page just has no button. */
	titleUrl: protectedProcedure
		.input(z.object({ titleId: z.string().min(1) }))
		.query(async ({ input }) => {
			try {
				return { url: await plexConnection.titleUrl(input.titleId) };
			} catch (err) {
				logger.warn({ err }, "plex: no link to the title");
				return { url: null };
			}
		}),

	cleanup: router({
		list: protectedProcedure.query(() => mapErrors(() => cleanup.overview())),

		remove: protectedProcedure
			.input(z.object({ hashes: z.array(hashSchema).min(1) }))
			.mutation(({ input }) => mapErrors(() => cleanup.remove(input.hashes))),

		setKept: protectedProcedure
			.input(z.object({ hash: hashSchema, isKept: z.boolean() }))
			.mutation(async ({ input }) => {
				await engine.setKept(input.hash, input.isKept);
				return { ok: true as const };
			}),
	}),
});
