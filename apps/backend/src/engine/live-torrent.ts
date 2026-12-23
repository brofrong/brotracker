import { parseTorrentId } from "@brotracker/rutracker-ts/tracker/torrent-id";

import { deriveStateKind, mibpsToBytes, STATE_LABELS } from "./engine-state";
import type { LiveTorrent, TorrentMeta } from "./engine.types";
import type { RqbitTorrentDetails } from "./rqbit.types";

/** The tracker a topic link points at; `null` without a link or for trackers the UI has no badge for. */
function trackerOf(topicId: string | null): LiveTorrent["tracker"] {
	if (topicId === null) {
		return null;
	}
	try {
		const { source } = parseTorrentId(topicId);
		return source === "rutor" ? null : source;
	} catch {
		// An unparseable id must not break the whole list.
		return null;
	}
}

/**
 * Maps a rqbit torrent (details + stats) to our API's `LiveTorrent` shape.
 *
 * Pure: the caller owns the zero-speed tracking map and passes `zeroSpeedSinceMs` in via `ctx`.
 */
export function toLiveTorrent(
	d: RqbitTorrentDetails,
	meta: TorrentMeta | null,
	ctx: { nowMs: number; zeroSpeedSinceMs: number | null },
): LiveTorrent {
	const stats = d.stats;
	const totalBytes = stats?.total_bytes ?? 0;
	const progressBytes = stats?.progress_bytes ?? 0;
	const finished = stats?.finished ?? false;

	const downloadSpeed = mibpsToBytes(stats?.live?.download_speed.mbps ?? 0);
	const uploadSpeed = mibpsToBytes(stats?.live?.upload_speed.mbps ?? 0);

	const stateKind = deriveStateKind(stats, ctx.zeroSpeedSinceMs, ctx.nowMs);

	return {
		id: d.info_hash,
		name: d.name ?? d.info_hash,
		progress: totalBytes ? progressBytes / totalBytes : 0,
		size: totalBytes,
		downloadedBytes: progressBytes,
		sessionUploadedBytes: stats?.uploaded_bytes ?? 0,
		downloadSpeed,
		uploadSpeed,
		etaSeconds:
			downloadSpeed > 0 && !finished
				? Math.ceil((totalBytes - progressBytes) / downloadSpeed)
				: null,
		addedOn: meta?.addedAt ? Math.floor(meta.addedAt.getTime() / 1000) : 0,
		savePath: d.output_folder,
		stateKind,
		stateLabel: STATE_LABELS[stateKind],
		topicId: meta?.topicId ?? null,
		error: stats?.error ?? null,
		folderPresetId: meta?.folderPresetId ?? null,
		tracker: trackerOf(meta?.topicId ?? null),
	};
}
