ALTER TABLE "title_watches" ADD COLUMN "wanted" jsonb;--> statement-breakpoint
ALTER TABLE "title_watches" ADD COLUMN "ignored_topics" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "title_watches" ADD COLUMN "release_title" text;--> statement-breakpoint
ALTER TABLE "title_watches" ADD COLUMN "findings" jsonb;--> statement-breakpoint
ALTER TABLE "title_watches" ADD COLUMN "schedule" jsonb;--> statement-breakpoint
ALTER TABLE "title_watches" ADD COLUMN "episodes" jsonb;--> statement-breakpoint
ALTER TABLE "title_watches" ADD COLUMN "pack_downloaded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "title_watches" ADD COLUMN "completed_by" text;--> statement-breakpoint
ALTER TABLE "title_watches" ADD COLUMN "keep_watching" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "title_watch_events_title_id_idx" ON "title_watch_events" ("title_id","created_at");