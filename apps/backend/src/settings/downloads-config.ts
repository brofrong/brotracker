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
};

export type DownloadsConfig = {
	presets: FolderPreset[];
	limits: { downloadBps: number | null; uploadBps: number | null };
};

export const DEFAULT_DOWNLOADS_CONFIG: DownloadsConfig = {
	presets: [
		{ id: "films", name: "Фильмы", relativePath: "films", kind: "films" },
		{ id: "series", name: "Сериалы", relativePath: "series", kind: "tv" },
	],
	limits: { downloadBps: null, uploadBps: null },
};

const relativePathSchema = z
	.string()
	.trim()
	.min(1, "Path is required")
	.refine((value) => !value.startsWith("/"), {
		message: "Must be relative (no leading '/')",
	})
	.refine((value) => !value.split(/[/\\]+/).includes(".."), {
		message: "Must not contain a '..' segment",
	});

const folderPresetSchema = z.object({
	id: z.string().trim().min(1, "Id is required"),
	name: z.string().trim().min(1, "Name is required"),
	relativePath: relativePathSchema,
	kind: z.enum(["films", "tv", "other"]),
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

/** First preset matching `kind`, else the first preset overall. */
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
