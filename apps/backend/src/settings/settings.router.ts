import type { TrackerSource } from "@brotracker/rutracker-ts/tracker/torrent-id";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { fetchWithProxy } from "../http/fetch-with-proxy";
import { testQbittorrentConnection } from "../qbittorent/qbittorent.client";
import { TrackerNotConfiguredError } from "../torrent/torrent.tracker";
import type { TrackerDiagnosticsResult } from "../torrent/tracker-diagnostics";
import { trackerDiagnostics } from "../torrent/tracker-diagnostics.live";
import { protectedProcedure, router } from "../trpc";
import { env } from "../utils/env";
import { logger } from "../utils/logger";
import { downloadsConfigSchema } from "./downloads-config";
import { kinozalConfigSchema } from "./kinozal-config";
import { MissingSecretError, proxyUrlSchema } from "./provider-config";
import { providerConfig } from "./provider-config.live";
import {
	loadDownloadsConfig,
	resolveTmdbCredentials,
	saveDownloadsSettings,
	saveKinozalSettings,
	saveQbittorrentSettings,
	saveRutorSettings,
	saveRutrackerSettings,
	saveTmdbSettings,
} from "./provider-settings";
import {
	loadWatchlistSettings,
	saveWatchlistSettings,
	watchlistSettingsSchema,
} from "./watchlist-settings";

const trackerSetInputSchema = z.object({
	login: z.string().trim().min(1, "Login is required"),
	/** Empty string keeps the existing password. */
	password: z.string(),
	proxyUrl: proxyUrlSchema,
	enabled: z.boolean().optional(),
});

const kinozalSetInputSchema = trackerSetInputSchema.extend({
	autoHost: z.boolean().optional(),
	host: kinozalConfigSchema.shape.host,
});

const rutorSetInputSchema = z.object({
	proxyUrl: proxyUrlSchema,
	enabled: z.boolean().optional(),
});

const qbittorrentSetInputSchema = z.object({
	url: z.string().trim().min(1, "URL is required"),
	/** Empty string keeps the existing API key. */
	apiKey: z.string(),
	filmsPath: z.string(),
	seriesPath: z.string(),
});

const tmdbSetInputSchema = z.object({
	/** Empty string keeps the existing API key. */
	apiKey: z.string(),
	proxyUrl: proxyUrlSchema,
});

function mapSecretError(error: unknown): never {
	if (error instanceof MissingSecretError) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: error.message,
		});
	}
	throw error;
}

async function testTmdbConnection(): Promise<{ ok: true }> {
	const credentials = await resolveTmdbCredentials();
	if (!credentials) {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "TMDB API key is not configured. Set it in Settings.",
		});
	}

	const url = `https://api.themoviedb.org/3/configuration?api_key=${encodeURIComponent(credentials.apiKey)}`;
	try {
		const response = await fetchWithProxy(url, {
			headers: { Accept: "application/json" },
			proxyUrl: credentials.proxyUrl,
		});
		if (!response.ok) {
			throw new TRPCError({
				code: "BAD_REQUEST",
				message: `TMDB ответил ${response.status}`,
			});
		}
		return { ok: true as const };
	} catch (error) {
		if (error instanceof TRPCError) {
			throw error;
		}
		logger.warn(
			{ err: error instanceof Error ? error.message : String(error) },
			"tmdb connection test failed",
		);
		throw new TRPCError({
			code: "BAD_REQUEST",
			message:
				error instanceof Error ? error.message : "TMDB connection failed",
		});
	}
}

async function testTrackerConnection(
	source: TrackerSource,
): Promise<TrackerDiagnosticsResult> {
	try {
		return await trackerDiagnostics.diagnose(source);
	} catch (error) {
		if (error instanceof TrackerNotConfiguredError) {
			throw new TRPCError({
				code: "PRECONDITION_FAILED",
				message: error.message,
			});
		}
		throw error;
	}
}

export const settingsRouter = router({
	providers: router({
		rutracker: router({
			get: protectedProcedure.query(async () => providerConfig.getRutracker()),

			set: protectedProcedure
				.input(trackerSetInputSchema)
				.mutation(async ({ input }) => {
					try {
						return await saveRutrackerSettings(input);
					} catch (error) {
						mapSecretError(error);
					}
				}),

			test: protectedProcedure.mutation(async () =>
				testTrackerConnection("rutracker"),
			),
		}),

		kinozal: router({
			get: protectedProcedure.query(async () => providerConfig.getKinozal()),

			set: protectedProcedure
				.input(kinozalSetInputSchema)
				.mutation(async ({ input }) => {
					try {
						return await saveKinozalSettings(input);
					} catch (error) {
						mapSecretError(error);
					}
				}),

			test: protectedProcedure.mutation(async () =>
				testTrackerConnection("kinozal"),
			),
		}),

		rutor: router({
			get: protectedProcedure.query(async () => providerConfig.getRutor()),

			set: protectedProcedure
				.input(rutorSetInputSchema)
				.mutation(async ({ input }) => saveRutorSettings(input)),

			test: protectedProcedure.mutation(async () =>
				testTrackerConnection("rutor"),
			),
		}),

		qbittorrent: router({
			get: protectedProcedure.query(async () =>
				providerConfig.getQbittorrent(),
			),

			set: protectedProcedure
				.input(qbittorrentSetInputSchema)
				.mutation(async ({ input }) => {
					try {
						return await saveQbittorrentSettings(input);
					} catch (error) {
						mapSecretError(error);
					}
				}),

			test: protectedProcedure.mutation(async () => {
				try {
					return await testQbittorrentConnection();
				} catch (error) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: error instanceof Error ? error.message : String(error),
					});
				}
			}),
		}),

		tmdb: router({
			get: protectedProcedure.query(async () => providerConfig.getTmdb()),

			set: protectedProcedure
				.input(tmdbSetInputSchema)
				.mutation(async ({ input }) => {
					try {
						return await saveTmdbSettings(input);
					} catch (error) {
						mapSecretError(error);
					}
				}),

			test: protectedProcedure.mutation(async () => testTmdbConnection()),
		}),
	}),

	downloads: router({
		get: protectedProcedure.query(async () => {
			const config = await loadDownloadsConfig();
			return {
				...config,
				root: env.DOWNLOADS_DIR,
				listenPort: env.RQBIT_LISTEN_PORT,
			};
		}),

		set: protectedProcedure
			.input(downloadsConfigSchema)
			.mutation(async ({ input }) => saveDownloadsSettings(input)),
	}),

	watchlist: router({
		get: protectedProcedure.query(async () => loadWatchlistSettings()),

		set: protectedProcedure
			.input(watchlistSettingsSchema)
			.mutation(async ({ input }) => saveWatchlistSettings(input)),
	}),
});
