/**
 * Writes the records behind the Stats page: one row per hour of engine
 * activity, and one per torrent with everything it has uploaded.
 */
import {
	checkHDR,
	checkResolution,
} from "@brotracker/rutracker-ts/tracker/search-engine/rutracker/format";
import { sql } from "drizzle-orm";

import { db } from "../db/db";
import { engineTorrentStats } from "../db/engine/engine-torrent-stats.schema";
import { transferHourlyStats } from "../db/transfer/transfer-hourly-stats.schema";

export type ActivitySample = {
	downloadedBytes: number;
	uploadedBytes: number;
	downloadSpeed: number;
	uploadSpeed: number;
	freeSpaceBytes: number | null;
};

export type TorrentSample = {
	infoHash: string;
	name: string;
	sizeBytes: number;
	/** Since rqbit started the torrent. */
	sessionUploadedBytes: number;
	topicId: string | null;
	folderPresetId: string | null;
	addedAt: Date | null;
};

function active(speed: number) {
	return speed > 0
		? { extreme: speed, samples: 1 }
		: { extreme: null, samples: 0 };
}

export function createActivityLog(
	database: Pick<typeof db, "execute" | "insert"> = db,
) {
	return {
		/** Folds one engine reading into its hour. */
		async recordActivity(sample: ActivitySample, now: Date): Promise<void> {
			const down = active(sample.downloadSpeed);
			const up = active(sample.uploadSpeed);
			const hour = new Date(now);
			hour.setUTCMinutes(0, 0, 0);
			const t = transferHourlyStats;
			await database
				.insert(t)
				.values({
					hour,
					downloadedBytes: sample.downloadedBytes,
					uploadedBytes: sample.uploadedBytes,
					freeSpaceBytes: sample.freeSpaceBytes,
					samples: 1,
					minDownloadSpeed: down.extreme,
					maxDownloadSpeed: down.extreme,
					sumDownloadSpeed: sample.downloadSpeed,
					activeDownloadSamples: down.samples,
					minUploadSpeed: up.extreme,
					maxUploadSpeed: up.extreme,
					sumUploadSpeed: sample.uploadSpeed,
					activeUploadSamples: up.samples,
				})
				.onConflictDoUpdate({
					target: t.hour,
					// least/greatest skip nulls, so an idle sample leaves the range alone.
					set: {
						downloadedBytes: sql`excluded.downloaded_bytes`,
						uploadedBytes: sql`excluded.uploaded_bytes`,
						freeSpaceBytes: sql`coalesce(excluded.free_space_bytes, ${t.freeSpaceBytes})`,
						samples: sql`${t.samples} + 1`,
						minDownloadSpeed: sql`least(${t.minDownloadSpeed}, excluded.min_download_speed)`,
						maxDownloadSpeed: sql`greatest(${t.maxDownloadSpeed}, excluded.max_download_speed)`,
						sumDownloadSpeed: sql`${t.sumDownloadSpeed} + excluded.sum_download_speed`,
						activeDownloadSamples: sql`${t.activeDownloadSamples} + excluded.active_download_samples`,
						minUploadSpeed: sql`least(${t.minUploadSpeed}, excluded.min_upload_speed)`,
						maxUploadSpeed: sql`greatest(${t.maxUploadSpeed}, excluded.max_upload_speed)`,
						sumUploadSpeed: sql`${t.sumUploadSpeed} + excluded.sum_upload_speed`,
						activeUploadSamples: sql`${t.activeUploadSamples} + excluded.active_upload_samples`,
					},
				});
		},

		/** Takes the engine's whole list; torrents missing from it are marked removed. */
		async recordTorrents(list: TorrentSample[], now: Date): Promise<void> {
			const rows = list.map((torrent) => ({
				info_hash: torrent.infoHash.toLowerCase(),
				name: torrent.name,
				size_bytes: Math.round(torrent.sizeBytes),
				session_uploaded: Math.round(torrent.sessionUploadedBytes),
				topic_id: torrent.topicId,
				folder_preset_id: torrent.folderPresetId,
				resolution: checkResolution(torrent.name),
				// A file name without an HDR mark proves nothing: leave it unknown.
				hdr: checkHDR(torrent.name) === "HDR" ? "HDR" : null,
				added_at: torrent.addedAt?.toISOString() ?? null,
			}));
			const nowIso = now.toISOString();
			await database.execute(sql`
				WITH listed AS (
					SELECT * FROM jsonb_to_recordset(${JSON.stringify(rows)}::text::jsonb) AS x(
						info_hash text, name text, size_bytes bigint, session_uploaded bigint,
						topic_id text, folder_preset_id text, resolution text, hdr text, added_at timestamptz
					)
				),
				removed AS (
					UPDATE ${engineTorrentStats} t
					SET removed_at = ${nowIso}::timestamptz
					WHERE t.removed_at IS NULL
						AND NOT EXISTS (SELECT 1 FROM listed WHERE listed.info_hash = t.info_hash)
				)
				INSERT INTO ${engineTorrentStats} AS t (
					info_hash, name, size_bytes, uploaded_bytes, last_session_uploaded,
					topic_id, folder_preset_id, resolution, hdr, added_at, first_seen_at
				)
				SELECT info_hash, name, size_bytes, session_uploaded, session_uploaded,
					topic_id, folder_preset_id, resolution, hdr, added_at, ${nowIso}::timestamptz
				FROM listed
				ON CONFLICT (info_hash) DO UPDATE SET
					name = excluded.name,
					-- 0 while rqbit is still checking the files
					size_bytes = CASE WHEN excluded.size_bytes > 0 THEN excluded.size_bytes ELSE t.size_bytes END,
					uploaded_bytes = t.uploaded_bytes + CASE
						WHEN excluded.last_session_uploaded >= t.last_session_uploaded
						THEN excluded.last_session_uploaded - t.last_session_uploaded
						ELSE excluded.last_session_uploaded
					END,
					last_session_uploaded = excluded.last_session_uploaded,
					topic_id = coalesce(excluded.topic_id, t.topic_id),
					folder_preset_id = coalesce(excluded.folder_preset_id, t.folder_preset_id),
					resolution = excluded.resolution,
					hdr = excluded.hdr,
					added_at = coalesce(excluded.added_at, t.added_at),
					removed_at = NULL
				WHERE (t.name, t.size_bytes, t.last_session_uploaded, t.topic_id, t.folder_preset_id, t.added_at, t.removed_at)
					IS DISTINCT FROM
					(excluded.name, excluded.size_bytes, excluded.last_session_uploaded, excluded.topic_id, excluded.folder_preset_id, excluded.added_at, NULL::timestamptz)
			`);
		},
	};
}

export type ActivityLog = ReturnType<typeof createActivityLog>;
