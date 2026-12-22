import { z } from "zod";

/** A single file inside a torrent, as rqbit reports it. */
export const rqbitFileSchema = z
	.object({
		name: z.string(),
		components: z.array(z.string()),
		length: z.number(),
		included: z.boolean(),
		// Only `isPadFile` reads it, defensively: an unexpected shape (e.g. null) must not
		// fail the whole torrent list.
		attributes: z.unknown().optional(),
	})
	.passthrough();

export type RqbitFile = z.infer<typeof rqbitFileSchema>;

const rqbitSpeedSchema = z.object({ mbps: z.number() }).passthrough();

export const rqbitStatsSchema = z
	.object({
		state: z.enum(["initializing", "live", "paused", "error"]),
		file_progress: z.array(z.number()),
		error: z.string().nullable(),
		progress_bytes: z.number(),
		uploaded_bytes: z.number(),
		total_bytes: z.number(),
		finished: z.boolean(),
		live: z
			.object({
				download_speed: rqbitSpeedSchema,
				upload_speed: rqbitSpeedSchema,
			})
			.passthrough()
			.nullable(),
	})
	.passthrough();

export type RqbitStats = z.infer<typeof rqbitStatsSchema>;

/** Shape of a torrent as returned by `GET /torrents?with_stats=true` and the `details` of `POST /torrents`. */
export const rqbitTorrentDetailsSchema = z
	.object({
		info_hash: z.string(),
		name: z.string().nullable(),
		output_folder: z.string(),
		files: z.array(rqbitFileSchema).optional(),
		stats: rqbitStatsSchema.optional(),
	})
	.passthrough();

export type RqbitTorrentDetails = z.infer<typeof rqbitTorrentDetailsSchema>;

export const rqbitListTorrentsResponseSchema = z
	.object({
		torrents: z.array(rqbitTorrentDetailsSchema),
	})
	.passthrough();

export const rqbitAddTorrentResponseSchema = z
	.object({
		id: z.number().nullable(),
		details: rqbitTorrentDetailsSchema,
		output_folder: z.string(),
		seen_peers: z.unknown().optional(),
	})
	.passthrough();

/** Session-wide transfer stats from `GET /stats`. */
export const rqbitSessionStatsSchema = z
	.object({
		counters: z
			.object({
				fetched_bytes: z.number(),
				uploaded_bytes: z.number(),
			})
			.passthrough(),
		download_speed: rqbitSpeedSchema,
		upload_speed: rqbitSpeedSchema,
	})
	.passthrough();

export type RqbitSessionStats = z.infer<typeof rqbitSessionStatsSchema>;

/** Global rate limits from `GET/POST /torrents/limits`. `null` means unlimited. */
export const rqbitLimitsSchema = z
	.object({
		download_bps: z.number().nullable(),
		upload_bps: z.number().nullable(),
	})
	.passthrough();

export type RqbitLimits = z.infer<typeof rqbitLimitsSchema>;

/** Live peers from `GET /torrents/{id}/peer_stats`, keyed by address. */
export const rqbitPeerStatsSchema = z
	.object({
		peers: z.record(
			z.string(),
			z
				.object({
					counters: z
						.object({
							fetched_bytes: z.number(),
							uploaded_bytes: z.number(),
						})
						.passthrough(),
					state: z.string(),
					conn_kind: z.string().nullish(),
					client_name: z.string().nullish(),
				})
				.passthrough(),
		),
	})
	.passthrough();

export type RqbitPeerStats = z.infer<typeof rqbitPeerStatsSchema>;
