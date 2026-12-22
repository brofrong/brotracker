CREATE TABLE "engine_counters" (
	"id" text PRIMARY KEY DEFAULT 'total',
	"total_downloaded" bigint DEFAULT 0 NOT NULL,
	"total_uploaded" bigint DEFAULT 0 NOT NULL,
	"last_session_downloaded" bigint DEFAULT 0 NOT NULL,
	"last_session_uploaded" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "engine_torrent" (
	"info_hash" text PRIMARY KEY,
	"topic_id" text,
	"folder_preset_id" text,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
