import {
	bigint,
	pgTable,
	primaryKey,
	text,
	timestamp,
} from "drizzle-orm/pg-core";

/**
 * When a Plex profile was last seen playing an item. Plex's own history only has finished
 * views, so this is how an unfinished one is noticed.
 */
export const plexPlayback = pgTable(
	"plex_playback",
	{
		accountId: bigint("account_id", { mode: "number" }).notNull(),
		ratingKey: text("rating_key").notNull(),
		lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
	},
	(table) => [primaryKey({ columns: [table.accountId, table.ratingKey] })],
);
