import path from "node:path";

import {
	type DownloadsConfig,
	findPresetForKind,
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
	/** qB's own file `index` of each skipped (priority 0) file; may have gaps (BEP47 pad files are hidden). */
	skippedFiles: number[];
	/** The files to keep, as qB reports them: its `index`, path (`name`) and size. */
	wantedFiles: QbWantedFile[];
};

export type QbWantedFile = { index: number; name: string; size: number };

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
		wantedFiles: files
			.filter((file) => file.priority !== 0)
			.map((file) => ({ index: file.index, name: file.name, size: file.size })),
	};
}

/** Splits a path into non-empty segments; a trailing (or doubled) "/" never produces an empty segment. */
function segments(p: string): string[] {
	return p.split("/").filter((segment) => segment.length > 0);
}

/**
 * One mapping per configured qB save-path field: `filmsPath` → the `films` preset's
 * absolute path, `seriesPath` → the `tv` preset's. Empty qB paths are skipped, and so is a
 * field whose preset kind doesn't exist: defaulting series into the films folder (or the
 * reverse) would misplace the library, so the user has to add that mapping by hand.
 */
export function defaultMappings(
	qb: { filmsPath: string; seriesPath: string },
	root: string,
	cfg: DownloadsConfig,
): PathMapping[] {
	const mappings: PathMapping[] = [];
	const films = findPresetForKind(cfg, "films");
	if (qb.filmsPath && films) {
		mappings.push({ from: qb.filmsPath, to: presetPath(root, films) });
	}
	const series = findPresetForKind(cfg, "tv");
	if (qb.seriesPath && series) {
		mappings.push({ from: qb.seriesPath, to: presetPath(root, series) });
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

export class OnlyFilesMismatchError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "OnlyFilesMismatchError";
	}
}

/** A file in the engine's own view of the torrent (`previewTorrent`), indexed the way `only_files` is. */
export type EngineTorrentFile = {
	index: number;
	path: string[];
	length: number;
};

function joinPath(parts: string[]): string {
	return parts.filter((part) => part.length > 0).join("/");
}

/**
 * The engine-side `only_files` indices for the files the user kept in qB; `undefined` when
 * nothing was skipped (the engine then takes every file).
 *
 * Indices can't be carried over from qB: qB hides BEP47 pad files from its file list while
 * keeping libtorrent's index, and the engine indexes every file in the torrent's info
 * (pads included). So each wanted qB file is matched to the engine's list by path and size.
 * qB names a multi-file torrent's files `<root folder>/<path in torrent>` (the root can be
 * renamed), and the engine lists the path in the torrent only, so the qB name is tried
 * without its first segment first, then as is (single-file or no-subfolder layouts).
 * Throws `OnlyFilesMismatchError` if any wanted file has no match; guessing could fetch a
 * file the user skipped into the library.
 */
export function resolveOnlyFiles(
	item: { skippedFiles: number[]; wantedFiles: QbWantedFile[] },
	engineFiles: EngineTorrentFile[],
): number[] | undefined {
	if (item.skippedFiles.length === 0) {
		return undefined;
	}
	if (item.wantedFiles.length === 0) {
		throw new OnlyFilesMismatchError(
			"All files of this torrent are skipped in qBittorrent; nothing to migrate",
		);
	}

	const byPath = new Map<string, EngineTorrentFile>();
	for (const file of engineFiles) {
		byPath.set(joinPath(file.path), file);
	}

	const indices = new Set<number>();
	for (const wanted of item.wantedFiles) {
		const parts = wanted.name.split(/[/\\]+/).filter((part) => part.length > 0);
		const candidates =
			parts.length > 1
				? [joinPath(parts.slice(1)), joinPath(parts)]
				: [joinPath(parts)];
		const matches = new Set(
			candidates
				.map((candidate) => byPath.get(candidate))
				.filter(
					(file): file is EngineTorrentFile =>
						file !== undefined && file.length === wanted.size,
				),
		);
		const [match, ...others] = [...matches];
		if (!match) {
			throw new OnlyFilesMismatchError(
				`File "${wanted.name}" from qBittorrent was not found in the torrent; selected files can't be carried over`,
			);
		}
		if (others.length > 0) {
			throw new OnlyFilesMismatchError(
				`File "${wanted.name}" from qBittorrent matches more than one file in the torrent; selected files can't be carried over`,
			);
		}
		indices.add(match.index);
	}

	return [...indices].sort((a, b) => a - b);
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
