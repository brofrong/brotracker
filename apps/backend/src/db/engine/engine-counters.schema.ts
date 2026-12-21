import { bigint, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Single-row (id = "total") accumulator for all-time transfer counters.
 * rqbit's own session stats reset to 0 on process restart; `lastSession*`
 * lets `accumulateCounters` detect the reset and keep `total*` monotonic.
 */
export const engineCounters = pgTable("engine_counters", {
	id: text("id").primaryKey().default("total"),
	totalDownloaded: bigint("total_downloaded", { mode: "number" })
		.notNull()
		.default(0),
	totalUploaded: bigint("total_uploaded", { mode: "number" })
		.notNull()
		.default(0),
	lastSessionDownloaded: bigint("last_session_downloaded", { mode: "number" })
		.notNull()
		.default(0),
	lastSessionUploaded: bigint("last_session_uploaded", { mode: "number" })
		.notNull()
		.default(0),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
});
