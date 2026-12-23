import { bigint, integer, pgTable, timestamp } from "drizzle-orm/pg-core";

/**
 * One row per clock hour of torrent engine activity, kept forever. Feeds the
 * Stats page: hours (unlike UTC days) can be regrouped into the viewer's days.
 *
 * `*_bytes` are the all-time counters at the end of the hour, so traffic is a
 * diff between rows. They are null for hours backfilled from speed samples,
 * recorded before the counters were collected hourly. `min`/`max` cover active
 * samples only (speed > 0); an hour without a row was not observed.
 */
export const transferHourlyStats = pgTable("transfer_hourly_stats", {
	hour: timestamp("hour", { withTimezone: true }).primaryKey(),
	downloadedBytes: bigint("downloaded_bytes", { mode: "number" }),
	uploadedBytes: bigint("uploaded_bytes", { mode: "number" }),
	freeSpaceBytes: bigint("free_space_bytes", { mode: "number" }),
	samples: integer("samples").notNull(),
	minDownloadSpeed: bigint("min_download_speed", { mode: "number" }),
	maxDownloadSpeed: bigint("max_download_speed", { mode: "number" }),
	sumDownloadSpeed: bigint("sum_download_speed", { mode: "number" }).notNull(),
	activeDownloadSamples: integer("active_download_samples").notNull(),
	minUploadSpeed: bigint("min_upload_speed", { mode: "number" }),
	maxUploadSpeed: bigint("max_upload_speed", { mode: "number" }),
	sumUploadSpeed: bigint("sum_upload_speed", { mode: "number" }).notNull(),
	activeUploadSamples: integer("active_upload_samples").notNull(),
});
