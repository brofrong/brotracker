import { bigint, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export type TitleWatchEventKind =
	| "torrent-updated"
	| "progress-changed"
	| "completed"
	| "check-failed"
	| "download-started"
	| "downloaded"
	| "add-failed"
	| "waiting-started"
	| "wanted-changed"
	| "search-result"
	| "next-season"
	| "paused"
	| "resumed"
	| "finished"
	| "restored"
	| "reopened";

export const titleWatchEvents = pgTable(
	"title_watch_events",
	{
		id: text("id").primaryKey(),
		titleId: text("title_id"),
		topicUrl: text("topic_url"),
		kind: text("kind").$type<TitleWatchEventKind>().notNull(),
		message: text("message"),
		previousSize: bigint("previous_size", { mode: "number" }),
		newSize: bigint("new_size", { mode: "number" }),
		createdAt: timestamp("created_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(table) => [
		index("title_watch_events_created_at_idx").on(table.createdAt),
		index("title_watch_events_title_id_idx").on(table.titleId, table.createdAt),
	],
);
