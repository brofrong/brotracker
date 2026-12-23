import { bigint, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * What the engine held and how much each torrent gave back, for the Stats page.
 * rqbit's per-torrent upload counter restarts from 0 with the torrent, so
 * `uploadedBytes` accumulates it (`lastSessionUploaded` detects the reset).
 * Removed torrents stay with `removedAt` set: their uploads still count.
 */
export const engineTorrentStats = pgTable("engine_torrent_stats", {
	infoHash: text("info_hash").primaryKey(),
	name: text("name").notNull(),
	sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
	topicId: text("topic_id"),
	folderPresetId: text("folder_preset_id"),
	resolution: text("resolution").$type<"4K" | "1080p" | "720p" | "SD">(),
	hdr: text("hdr").$type<"HDR" | "SDR">(),
	uploadedBytes: bigint("uploaded_bytes", { mode: "number" }).notNull(),
	lastSessionUploaded: bigint("last_session_uploaded", {
		mode: "number",
	}).notNull(),
	/** When the torrent was added to the engine; null when unknown. */
	addedAt: timestamp("added_at", { withTimezone: true }),
	/** Uploads are counted from here on. */
	firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
	removedAt: timestamp("removed_at", { withTimezone: true }),
});
