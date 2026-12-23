import { TRACKER_SOURCES } from "@brotracker/rutracker-ts/tracker/torrent-id";
import { TRPCError } from "@trpc/server";
import z from "zod";

import { catalog } from "../catalog";
import { protectedProcedure, router } from "../trpc";
import { covers } from "./covers";
import {
	TorrentFileGatewayError,
	TorrentFilePreconditionError,
} from "./torrent-file";
import { fetchTorrentFile } from "./torrent-file.live";

const searchOptionsSchema = z
	.object({
		/** `any` = games, music, books and all else, not just films and series. */
		category: z.enum(["films", "tv", "any"]).optional(),
		sortType: z
			.enum([
				"downloadsTimes",
				"themeName",
				"seedsCount",
				"leechesCount",
				"fileSize",
			])
			.optional(),
		sortOrder: z.enum(["ascending", "descending"]).optional(),
	})
	.default({});

const torrentIdSchema = z
	.string()
	.regex(new RegExp(`^(?:(?:${TRACKER_SOURCES.join("|")}):)?\\d+$`));

export const torrentRouter = router({
	/** The best releases of the latest searches. */
	recent: protectedProcedure
		.input(
			z
				.object({
					limit: z.number().int().min(1).max(100).optional(),
				})
				.optional(),
		)
		.query(async ({ input }) => {
			return catalog.listRecent(input?.limit ?? 50);
		}),

	/**
	 * Covers of the releases on screen, topmost first. Missing ones start
	 * loading: ask again while any is `loading`.
	 */
	covers: protectedProcedure
		.input(z.object({ torrentIds: z.array(torrentIdSchema).max(100) }))
		.query(({ input }) => covers.request(input.torrentIds)),

	/**
	 * Search all enabled trackers, answering as each one finishes. Every event is
	 * a full snapshot; the stream ends once no tracker is searching.
	 */
	searchLive: protectedProcedure
		.input(
			z.object({
				search: z.string().trim().min(1),
				options: searchOptionsSchema,
				retryFailed: z.boolean().default(false),
			}),
		)
		.subscription(({ input, signal }) =>
			catalog.searchLive(input.search, input.options, {
				signal,
				retryFailed: input.retryFailed,
			}),
		),

	/** The `.torrent` file itself, base64-encoded, for saving on the user's computer. */
	downloadFile: protectedProcedure
		.input(z.object({ torrentFileUrl: z.string().url() }))
		.mutation(async ({ input }) => {
			try {
				const bytes = await fetchTorrentFile(input.torrentFileUrl);
				return { base64: Buffer.from(bytes).toString("base64") };
			} catch (error) {
				if (error instanceof TorrentFilePreconditionError) {
					throw new TRPCError({
						code: "PRECONDITION_FAILED",
						message: error.message,
					});
				}
				if (error instanceof TorrentFileGatewayError) {
					throw new TRPCError({ code: "BAD_GATEWAY", message: error.message });
				}
				throw error;
			}
		}),
});
