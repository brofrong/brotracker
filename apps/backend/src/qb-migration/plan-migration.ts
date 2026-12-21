import path from "node:path";

import {
	type DownloadsConfig,
	presetForKind,
	presetPath,
} from "../settings/downloads-config";
import type { QbittorrentTorrent, QbittorrentTorrentFile } from "./qb.types";
import { extractTopicIdFromTags } from "./topic-tag";

/** A qB path prefix mapped to an absolute path under `DOWNLOADS_DIR`. */
export type PathMapping = { from: string; to: string };

/** A torrent as read from qBittorrent, enriched with its file list. */
export type QbItem = {
	hash: string;
	name: string;
	savePath: string;
	contentPath: string;
	isMultiFile: boolean;
	addedOn: number;
	tags: string;
	skippedFiles: number[];
	fileCount: number;
};

export type PlannedItem = QbItem & {
	topicId: string | null;
	outputFolder: string | null;
	checkPath: string | null;
	status: "ready" | "no_mapping" | "already_in_engine";
};

/**
 * Maps a qB torrent and its file list into the planner's `QbItem` shape. `isMultiFile`
 * is strictly `files.length > 1`: a single file nested under a folder (its own path has
 * components, e.g. "Show.S01/file.mkv") is still one file, not a multi-file torrent —
 * getting this wrong makes `planMigration` point `outputFolder` at the file's parent
 * folder instead of its grandparent, so rqbit would write `file.mkv` as a *folder*.
 */
export function toQbItem(
	torrent: QbittorrentTorrent,
	files: QbittorrentTorrentFile[],
): QbItem {
	return {
		hash: torrent.hash,
		name: torrent.name,
		savePath: torrent.save_path,
		contentPath: torrent.content_path,
		isMultiFile: files.length > 1,
		addedOn: torrent.added_on,
		tags: torrent.tags,
		skippedFiles: files
			.filter((file) => file.priority === 0)
			.map((file) => file.index),
		fileCount: files.length,
	};
}

/** Splits a path into non-empty segments; a trailing (or doubled) "/" never produces an empty segment. */
function segments(p: string): string[] {
	return p.split("/").filter((segment) => segment.length > 0);
}

/**
 * One mapping per configured qB save-path field: `filmsPath` → the `films` preset's
 * absolute path, `seriesPath` → the `tv` preset's. Empty qB paths are skipped.
 */
export function defaultMappings(
	qb: { filmsPath: string; seriesPath: string },
	root: string,
	cfg: DownloadsConfig,
): PathMapping[] {
	const mappings: PathMapping[] = [];
	if (qb.filmsPath) {
		mappings.push({
			from: qb.filmsPath,
			to: presetPath(root, presetForKind(cfg, "films")),
		});
	}
	if (qb.seriesPath) {
		mappings.push({
			from: qb.seriesPath,
			to: presetPath(root, presetForKind(cfg, "tv")),
		});
	}
	return mappings;
}

/**
 * Rewrites `p` under the longest `from` prefix (compared by path segment, not by
 * character, so `/data/torrentsX` never matches a `/data/torrents` mapping). A
 * trailing "/" on either side of a mapping is ignored. Returns `null` when no
 * mapping's `from` is a prefix of `p`.
 */
export function mapPath(p: string, mappings: PathMapping[]): string | null {
	const pSegments = segments(p);

	let best: { to: string[]; fromLength: number } | null = null;
	for (const mapping of mappings) {
		const fromSegments = segments(mapping.from);
		if (fromSegments.length > pSegments.length) {
			continue;
		}
		const isPrefix = fromSegments.every(
			(segment, i) => segment === pSegments[i],
		);
		if (!isPrefix) {
			continue;
		}
		if (!best || fromSegments.length > best.fromLength) {
			best = { to: segments(mapping.to), fromLength: fromSegments.length };
		}
	}

	if (!best) {
		return null;
	}

	const rest = pSegments.slice(best.fromLength);
	return `/${[...best.to, ...rest].join("/")}`;
}

/** All file indices for the torrent minus `skippedFiles`; `undefined` when nothing was skipped. */
export function onlyFilesFor(item: {
	skippedFiles: number[];
	fileCount: number;
}): number[] | undefined {
	if (item.skippedFiles.length === 0) {
		return undefined;
	}
	const skipped = new Set(item.skippedFiles);
	const indices: number[] = [];
	for (let i = 0; i < item.fileCount; i++) {
		if (!skipped.has(i)) {
			indices.push(i);
		}
	}
	return indices;
}

/**
 * Plans each qB torrent for migration: already-present hashes are left for the user
 * to just drop from qB (`already_in_engine`), unmapped save paths can't be migrated
 * yet (`no_mapping`), and everything else is `ready`. `outputFolder` is the mapped
 * `contentPath` for multi-file torrents; rqbit writes `output_folder/<components>`
 * without the torrent name, so a single-file torrent (whose `contentPath` is the file
 * itself, not a folder) instead maps to its mapped `dirname`. Hashes are compared
 * case-insensitively since qB and rqbit don't guarantee the same casing.
 */
export function planMigration(
	items: QbItem[],
	mappings: PathMapping[],
	engineHashes: Set<string>,
): PlannedItem[] {
	return items.map((item) => {
		const topicId = extractTopicIdFromTags(item.tags);

		if (engineHashes.has(item.hash.toLowerCase())) {
			return {
				...item,
				topicId,
				outputFolder: null,
				checkPath: null,
				status: "already_in_engine",
			};
		}

		const mappedContentPath = mapPath(item.contentPath, mappings);
		if (mappedContentPath === null) {
			return {
				...item,
				topicId,
				outputFolder: null,
				checkPath: null,
				status: "no_mapping",
			};
		}

		return {
			...item,
			topicId,
			outputFolder: item.isMultiFile
				? mappedContentPath
				: path.dirname(mappedContentPath),
			checkPath: mappedContentPath,
			status: "ready",
		};
	});
}
