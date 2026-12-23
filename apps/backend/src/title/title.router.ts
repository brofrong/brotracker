import { TRPCError } from "@trpc/server";
import z from "zod";

import {
	AddFromTrackerGatewayError,
	AddFromTrackerPreconditionError,
} from "../engine/add-from-tracker";
import { parseAppLocale, toTmdbLanguage } from "../i18n/locale";
import { BROWSE_GENRES, BROWSE_SORTS } from "../tmdb/browse";
import { protectedProcedure, router } from "../trpc";
import {
	bestRelease,
	parseTitleId,
	relatedTitles,
	TitleAddError,
	titleLibrary,
	TitleLinkError,
	titleModule,
	titleStatuses,
	TitleWatchError,
	tmdbBrowse,
	watchlist,
	WatchlistError,
} from "./index";
import { wantedReleaseSchema } from "./release-rules";

type TmdbOutcome<T> =
	{ status: "ok"; data: T } | { status: "unavailable" } | { status: "error" };

function browseOrThrow<T>(outcome: TmdbOutcome<T>): T {
	if (outcome.status === "unavailable") {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "TMDB не настроен. Укажите API key в настройках.",
		});
	}
	if (outcome.status === "error") {
		throw new TRPCError({
			code: "BAD_GATEWAY",
			message: "Не удалось получить данные из TMDB.",
		});
	}
	return outcome.data;
}

async function mapWatchlistError<T>(action: () => Promise<T>): Promise<T> {
	try {
		return await action();
	} catch (error) {
		if (error instanceof WatchlistError) {
			throw new TRPCError({
				code: "PRECONDITION_FAILED",
				message: error.message,
			});
		}
		throw error;
	}
}

const watchIdSchema = z.object({ id: z.string().min(1) });

const cursorSchema = z.number().int().min(1).nullish();

const kindSchema = z.enum(["films", "tv"]);
const yearSchema = z.number().int().min(1870).max(2100);

const titleRefSchema = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("tmdb"),
		kind: z.enum(["films", "tv"]),
		tmdbId: z.number().int().positive(),
	}),
	z.object({
		type: z.literal("topic"),
		topicUrl: z.string().url(),
	}),
	z.object({
		type: z.literal("qb"),
		hash: z.string().min(1),
	}),
]);

function assertTitleId(id: string) {
	if (
		!id.startsWith("tmdb:") &&
		!id.startsWith("topic:") &&
		!id.startsWith("qb:")
	) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "Invalid title id",
		});
	}
}

export const titleRouter = router({
	resolve: protectedProcedure
		.input(titleRefSchema)
		.query(({ input }) => titleModule.resolve(input)),

	trending: protectedProcedure
		.input(z.object({ cursor: cursorSchema }).optional())
		.query(async ({ ctx, input }) => {
			const page = input?.cursor ?? 1;
			const language = toTmdbLanguage(ctx.locale);
			return browseOrThrow(await tmdbBrowse.fetchTrending(page, language));
		}),

	search: protectedProcedure
		.input(
			z.object({
				query: z.string().min(1),
				kind: kindSchema.optional(),
				year: yearSchema.optional(),
				cursor: cursorSchema,
			}),
		)
		.query(async ({ ctx, input }) => {
			const query = input.query.trim();
			if (!query) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Query is required",
				});
			}
			const language = toTmdbLanguage(ctx.locale);
			return browseOrThrow(
				await tmdbBrowse.search(
					{ query, kind: input.kind, year: input.year },
					input.cursor ?? 1,
					language,
				),
			);
		}),

	/** Search-box suggestions: the first few Titles for a half-typed query. */
	suggest: protectedProcedure
		.input(
			z.object({
				query: z.string().trim().min(1).max(200),
				limit: z.number().int().min(1).max(20).default(8),
			}),
		)
		.query(async ({ ctx, input }) => ({
			items: browseOrThrow(
				await tmdbBrowse.suggest(
					input.query,
					input.limit,
					toTmdbLanguage(ctx.locale),
				),
			),
		})),

	/** Browse by filters; with none of them it is today's trending. */
	discover: protectedProcedure
		.input(
			z.object({
				kind: kindSchema.optional(),
				genre: z.enum(BROWSE_GENRES).optional(),
				years: z.object({ from: yearSchema, to: yearSchema }).optional(),
				sort: z.enum(BROWSE_SORTS).optional(),
				cursor: cursorSchema,
			}),
		)
		.query(async ({ ctx, input }) => {
			const { cursor, ...filters } = input;
			return browseOrThrow(
				await tmdbBrowse.discover(
					filters,
					cursor ?? 1,
					toTmdbLanguage(ctx.locale),
				),
			);
		}),

	/** Downloaded / downloading / waiting per Title id, for poster cards. */
	statuses: protectedProcedure.query(() => titleStatuses()),

	get: protectedProcedure
		.input(z.object({ id: z.string().min(1) }))
		.query(async ({ ctx, input }) => {
			assertTitleId(input.id);
			return titleModule.get({
				id: input.id,
				language: toTmdbLanguage(ctx.locale),
			});
		}),

	/** Franchise and shared people of a TMDB Title; `null` for `topic:` / `qb:` Titles. */
	related: protectedProcedure
		.input(z.object({ id: z.string().min(1) }))
		.query(async ({ ctx, input }) => {
			assertTitleId(input.id);
			const parsed = parseTitleId(input.id);
			if (parsed?.type !== "tmdb") {
				return null;
			}
			return browseOrThrow(
				await relatedTitles.get({
					kind: parsed.kind,
					tmdbId: parsed.tmdbId,
					language: toTmdbLanguage(ctx.locale),
				}),
			);
		}),

	/** Which Titles (and series seasons) are already in the downloads. */
	library: protectedProcedure.query(() => titleLibrary.list()),

	torrents: protectedProcedure
		.input(
			z.object({
				id: z.string().min(1),
				query: z.string().min(1).optional(),
			}),
		)
		.query(async ({ ctx, input }) => {
			assertTitleId(input.id);
			return titleModule.torrents({
				id: input.id,
				query: input.query,
				language: toTmdbLanguage(ctx.locale),
			});
		}),

	/** `torrent.searchLive` with each release checked against the Title. */
	torrentsLive: protectedProcedure
		.input(
			z.object({
				id: z.string().min(1),
				query: z.string().trim().min(1),
				/** WebSocket calls carry no `x-locale` header. */
				locale: z.string().optional(),
				retryFailed: z.boolean().default(false),
			}),
		)
		.subscription(({ input, signal }) => {
			assertTitleId(input.id);
			return titleModule.torrentsLive(
				{
					id: input.id,
					query: input.query,
					language: toTmdbLanguage(parseAppLocale(input.locale)),
				},
				{ signal, retryFailed: input.retryFailed },
			);
		}),

	/** The release «Скачать» would take; `null` when the trackers have none. */
	bestRelease: protectedProcedure
		.input(
			z.object({
				id: z.string().startsWith("tmdb:"),
				season: z.number().int().positive().nullable(),
			}),
		)
		.query(({ input }) =>
			bestRelease({ titleId: input.id, season: input.season }),
		),

	add: protectedProcedure
		.input(
			z.object({
				torrentFileUrl: z.string().url(),
				kind: z.enum(["films", "tv"]),
				topicUrl: z.string().url(),
				titleId: z.string().min(1).optional(),
			}),
		)
		.mutation(async ({ input }) => {
			try {
				return await titleModule.add(input);
			} catch (error) {
				if (error instanceof TitleAddError) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: error.message,
					});
				}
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
				throw error;
			}
		}),

	setWatch: protectedProcedure
		.input(
			z.object({
				id: z.string().min(1),
				watch: z.enum(["tracking", "paused"]),
				topicUrl: z.string().url().optional(),
			}),
		)
		.mutation(async ({ input }) => {
			assertTitleId(input.id);
			try {
				return await titleModule.setWatch(input);
			} catch (error) {
				if (error instanceof TitleWatchError) {
					throw new TRPCError({
						code: "PRECONDITION_FAILED",
						message: error.message,
					});
				}
				throw error;
			}
		}),

	checkNow: protectedProcedure
		.input(z.object({ id: z.string().min(1) }))
		.mutation(async ({ input }) => {
			assertTitleId(input.id);
			return titleModule.checkNow(input);
		}),

	wait: protectedProcedure
		.input(
			z.object({
				id: z.string().min(1),
				/** Which release to wait for; `null` = the general rules. */
				wanted: wantedReleaseSchema.nullable().optional(),
			}),
		)
		.mutation(async ({ input }) => {
			if (!input.id.startsWith("tmdb:")) {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message: "Ждать можно только тайтл из TMDB",
				});
			}
			try {
				return await watchlist.wait({
					titleId: input.id,
					wanted: input.wanted,
				});
			} catch (error) {
				if (error instanceof WatchlistError) {
					throw new TRPCError({
						code: "PRECONDITION_FAILED",
						message: error.message,
					});
				}
				throw error;
			}
		}),

	watchlist: protectedProcedure.query(() => watchlist.list()),

	watchlistRemove: protectedProcedure
		.input(z.object({ id: z.string().min(1) }))
		.mutation(async ({ input }) => {
			await watchlist.remove(input);
			return { ok: true as const };
		}),

	watchlistSetState: protectedProcedure
		.input(
			z.object({
				id: z.string().min(1),
				watch: z.enum(["tracking", "paused"]),
			}),
		)
		.mutation(async ({ input }) => {
			try {
				return await watchlist.setState(input);
			} catch (error) {
				if (error instanceof WatchlistError) {
					throw new TRPCError({
						code: "PRECONDITION_FAILED",
						message: error.message,
					});
				}
				throw error;
			}
		}),

	watchlistCheck: protectedProcedure
		.input(z.object({ id: z.string().min(1) }))
		.mutation(({ input }) => watchlist.checkNow(input)),

	/** The whole «Жду» page: rows, recent finds, rules and the check schedule. */
	watchlistOverview: protectedProcedure.query(() => watchlist.overview()),

	/** The Title's watch as shown on its own page. */
	waitDetails: protectedProcedure
		.input(z.object({ titleId: z.string().min(1) }))
		.query(({ input }) => watchlist.details(input)),

	watchlistHistory: protectedProcedure
		.input(watchIdSchema)
		.query(({ input }) => watchlist.history(input)),

	watchlistSetWanted: protectedProcedure
		.input(watchIdSchema.extend({ wanted: wantedReleaseSchema.nullable() }))
		.mutation(({ input }) =>
			mapWatchlistError(() => watchlist.setWanted(input)),
		),

	watchlistRestore: protectedProcedure
		.input(
			watchIdSchema.extend({
				wanted: wantedReleaseSchema.nullable().optional(),
			}),
		)
		.mutation(({ input }) => mapWatchlistError(() => watchlist.restore(input))),

	watchlistFinish: protectedProcedure
		.input(watchIdSchema)
		.mutation(({ input }) => mapWatchlistError(() => watchlist.finish(input))),

	watchlistNextSeason: protectedProcedure
		.input(watchIdSchema)
		.mutation(({ input }) =>
			mapWatchlistError(() => watchlist.waitNextSeason(input)),
		),

	transferLinks: protectedProcedure.query(async () => {
		return titleModule.transferLinks();
	}),

	transferCards: protectedProcedure.query(({ ctx }) =>
		titleModule.transferCards({ language: toTmdbLanguage(ctx.locale) }),
	),

	linkTransfer: protectedProcedure
		.input(z.object({ hash: z.string().min(1), titleId: z.string().min(1) }))
		.mutation(async ({ input }) => {
			try {
				return await titleModule.linkTransfer(input);
			} catch (error) {
				if (error instanceof TitleLinkError) {
					throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
				}
				throw error;
			}
		}),
});
