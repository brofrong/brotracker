CREATE TABLE "engine_torrent_stats" (
	"info_hash" text PRIMARY KEY,
	"name" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"topic_id" text,
	"folder_preset_id" text,
	"resolution" text,
	"hdr" text,
	"uploaded_bytes" bigint NOT NULL,
	"last_session_uploaded" bigint NOT NULL,
	"added_at" timestamp with time zone,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "transfer_hourly_stats" (
	"hour" timestamp with time zone PRIMARY KEY,
	"downloaded_bytes" bigint,
	"uploaded_bytes" bigint,
	"free_space_bytes" bigint,
	"samples" integer NOT NULL,
	"min_download_speed" bigint,
	"max_download_speed" bigint,
	"sum_download_speed" bigint NOT NULL,
	"active_download_samples" integer NOT NULL,
	"min_upload_speed" bigint,
	"max_upload_speed" bigint,
	"sum_upload_speed" bigint NOT NULL,
	"active_upload_samples" integer NOT NULL
);
--> statement-breakpoint
-- Speeds of the last ~30 days are still in the raw samples; the counters of those hours are not.
INSERT INTO "transfer_hourly_stats" (
	"hour", "samples",
	"min_download_speed", "max_download_speed", "sum_download_speed", "active_download_samples",
	"min_upload_speed", "max_upload_speed", "sum_upload_speed", "active_upload_samples"
)
SELECT
	date_trunc('hour', "sampled_at", 'UTC'),
	count(*),
	min("download_speed") FILTER (WHERE "download_speed" > 0),
	max("download_speed") FILTER (WHERE "download_speed" > 0),
	coalesce(sum("download_speed"), 0),
	count(*) FILTER (WHERE "download_speed" > 0),
	min("upload_speed") FILTER (WHERE "upload_speed" > 0),
	max("upload_speed") FILTER (WHERE "upload_speed" > 0),
	coalesce(sum("upload_speed"), 0),
	count(*) FILTER (WHERE "upload_speed" > 0)
FROM "transfer_speed_samples"
GROUP BY 1;
