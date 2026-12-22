import path from "node:path";

import { z } from "zod";

import type { TitleKind } from "../title/title.types";

/** Folder presets reuse TitleKind; "other" covers anything that isn't a film or a show. */
export type PresetKind = TitleKind | "other";

export type FolderPreset = {
	id: string;
	name: string;
	relativePath: string;
	kind: PresetKind;
	/** Subfolder suggested for a manual add, with `{title}` / `{year}`; `""` means none. */
	subfolderTemplate: string;
};

export type DownloadsConfig = {
	presets: FolderPreset[];
	limits: { downloadBps: number | null; uploadBps: number | null };
};

export const DEFAULT_DOWNLOADS_CONFIG: DownloadsConfig = {
	presets: [
		{
			id: "films",
			name: "Фильмы",
			relativePath: "films",
			kind: "films",
			subfolderTemplate: "",
		},
		{
			id: "series",
			name: "Сериалы",
			relativePath: "series",
			kind: "tv",
			subfolderTemplate: "",
		},
	],
	limits: { downloadBps: null, uploadBps: null },
};

/**
 * True when `value` (relative to the downloads root) points at the root itself, e.g. ".", "./" or
 * "a/..". A preset there would make e.g. the series folder the whole downloads folder, so nightly
 * sync and replace-torrent would treat every torrent (films included) as a series.
 */
function resolvesToRoot(value: string): boolean {
	const normalized = path.posix.normalize(value.replace(/\\/g, "/"));
	return normalized === "." || normalized === "./";
}

const relativePathSchema = z
	.string()
	.trim()
	.min(1, "Path is required")
	.refine((value) => !value.startsWith("/"), {
		message: "Must be relative (no leading '/')",
	})
	.refine((value) => !value.split(/[/\\]+/).includes(".."), {
		message: "Must not contain a '..' segment",
	})
	.refine((value) => !resolvesToRoot(value), {
		message:
			"Must name a subfolder of the downloads folder, not the downloads folder itself",
	});

const folderPresetSchema = z.object({
	id: z.string().trim().min(1, "Id is required"),
	name: z.string().trim().min(1, "Name is required"),
	relativePath: relativePathSchema,
	kind: z.enum(["films", "tv", "other"]),
	subfolderTemplate: z.string().trim().default(""),
});

const limitsSchema = z.object({
	downloadBps: z.number().int().positive().nullable(),
	uploadBps: z.number().int().positive().nullable(),
});

export const downloadsConfigSchema = z.object({
	presets: z
		.array(folderPresetSchema)
		.min(1, "At least one preset is required"),
	limits: limitsSchema,
});

/** First preset of exactly `kind`, or `null` when none exists. Never falls back to another kind. */
export function findPresetForKind(
	config: DownloadsConfig,
	kind: PresetKind,
): FolderPreset | null {
	return config.presets.find((preset) => preset.kind === kind) ?? null;
}

/**
 * Where the series preset lives under `root`, or `null` when no preset has kind `tv`.
 * Strict on purpose: nightly sync and replace-torrent key off this path, and falling back to
 * another preset (e.g. the films folder) would make them treat films as series.
 */
export function seriesPathFor(
	root: string,
	config: DownloadsConfig,
): string | null {
	const preset = findPresetForKind(config, "tv");
	return preset ? presetPath(root, preset) : null;
}

/**
 * Placement for a user-initiated add: the first preset matching `kind`, else the first preset
 * overall. Only for choosing where a new torrent lands; anything that decides what a folder
 * *means* (series detection, migration defaults) must use `findPresetForKind` instead.
 */
export function presetForKind(
	config: DownloadsConfig,
	kind: PresetKind,
): FolderPreset {
	const match = config.presets.find((preset) => preset.kind === kind);
	if (match) {
		return match;
	}
	const fallback = config.presets[0];
	if (!fallback) {
		throw new Error("No folder presets configured");
	}
	return fallback;
}

export function presetPath(root: string, preset: FolderPreset): string {
	return path.join(root, preset.relativePath);
}

/** `/`, `\`, `:` and control characters become `_` so a torrent name is always a valid single path segment. */
function sanitizeName(name: string): string {
	// eslint-disable-next-line no-control-regex
	return name.replace(/[/\\:\x00-\x1f]/g, "_");
}

/**
 * Where a torrent's files land under `root`, given its output folder preset.
 * Single-file torrents go straight into the preset folder (matching qB's
 * default layout); multi-file torrents get a sanitized subfolder named after
 * the torrent. Throws if the resolved path would escape `root`.
 */
export function resolveOutputFolder(
	root: string,
	preset: FolderPreset,
	torrent: { name: string; isMultiFile: boolean },
): string {
	const base = presetPath(root, preset);
	const resolved = torrent.isMultiFile
		? path.join(base, sanitizeName(torrent.name))
		: base;

	const rootResolved = path.resolve(root);
	const resolvedAbs = path.resolve(resolved);
	const isRoot = resolvedAbs === rootResolved;
	const isUnderRoot = resolvedAbs.startsWith(rootResolved + path.sep);
	if (!isRoot && !isUnderRoot) {
		throw new Error(
			`Resolved output folder escapes downloads root: ${resolved}`,
		);
	}

	return resolved;
}

/**
 * A typed subfolder made safe segment by segment, by the same rules as the client's
 * `renderSubfolder`: forbidden and control characters are removed, each name is trimmed and
 * loses trailing dots and spaces. `""` when no segment keeps a letter or a digit.
 */
function sanitizeSubfolder(subfolder: string): string {
	const cleaned = subfolder
		.split("/")
		.map((segment) =>
			segment
				.replace(/[<>:"\\|?*\p{Cc}]/gu, "")
				.trim()
				.replace(/[.\s]+$/, ""),
		)
		.filter((segment) => segment !== "")
		.join("/");
	return /[\p{L}\p{N}]/u.test(cleaned) ? cleaned : "";
}

/**
 * Placement for a manual add: `subfolder` (user-editable, sanitized) under the preset folder, or
 * the default placement when it is blank. Throws `RangeError` for a subfolder that could leave
 * the preset folder or names no folder below it.
 */
export function resolveManualOutputFolder(
	root: string,
	preset: FolderPreset,
	subfolder: string,
	torrent: { name: string; isMultiFile: boolean },
): string {
	const typed = subfolder.trim();
	if (typed === "") {
		return resolveOutputFolder(root, preset, torrent);
	}

	// Checked before sanitizing, which must not turn an escape into an ordinary name.
	const cleaned = sanitizeSubfolder(typed);
	if (
		path.isAbsolute(typed) ||
		typed.split(/[/\\]+/).includes("..") ||
		cleaned === ""
	) {
		throw new RangeError(`Invalid subfolder: ${subfolder}`);
	}

	return path.join(presetPath(root, preset), cleaned);
}
