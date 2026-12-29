CREATE TABLE "plex_handled" (
	"key" text PRIMARY KEY,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plex_playback" (
	"account_id" bigint,
	"rating_key" text,
	"last_seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "plex_playback_pkey" PRIMARY KEY("account_id","rating_key")
);
--> statement-breakpoint
ALTER TABLE "engine_torrent" ADD COLUMN "seen_files" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "engine_torrent" ADD COLUMN "gone_files" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "engine_torrent" ADD COLUMN "is_kept" boolean DEFAULT false NOT NULL;