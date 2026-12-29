import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * What the Plex integration has already dealt with (`watchlist:<guid>`, `season:<titleId>:<n>`),
 * so that something the person took off «Жду» is not put back.
 */
export const plexHandled = pgTable("plex_handled", {
	key: text("key").primaryKey(),
	createdAt: timestamp("created_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
});
