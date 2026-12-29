import { boolean, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Metadata for torrents tracked by the embedded rqbit engine.
 * rqbit is the source of truth for live state (progress, speed); this table
 * only holds what rqbit doesn't: which title/topic a torrent belongs to,
 * which folder preset it was added into, and when it was added/completed.
 * No `tracker` column — derived from `topicId` via `trackerSourceFromTopicId`.
 * `infoHash` is stored lowercase.
 */
export const engineTorrent = pgTable("engine_torrent", {
	infoHash: text("info_hash").primaryKey(),
	topicId: text("topic_id"),
	folderPresetId: text("folder_preset_id"),
	addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
	completedAt: timestamp("completed_at", { withTimezone: true }),
	/** Absolute paths of files once seen complete on disk: only these can turn out deleted. */
	seenFiles: jsonb("seen_files").$type<string[]>().notNull().default([]),
	/** Absolute paths deleted outside brotracker, never to be downloaded again. */
	goneFiles: jsonb("gone_files").$type<string[]>().notNull().default([]),
	/** The person asked the cleanup of watched things to leave this one alone. */
	isKept: boolean("is_kept").notNull().default(false),
});
