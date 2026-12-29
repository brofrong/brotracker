import path from "node:path";

import type { RqbitTorrentDetails } from "./rqbit.types";

export type FileSystem = {
	unlink: (file: string) => Promise<void>;
	/** Must refuse a folder that is not empty. */
	rmdir: (dir: string) => Promise<void>;
};

export function isInside(parent: string, child: string): boolean {
	const relative = path.relative(parent, child);
	return (
		relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative)
	);
}

/** Absolute path of a torrent's file; `null` when it leads out of the torrent's folder. */
export function torrentFilePath(
	outputFolder: string,
	file: { components: string[] },
): string | null {
	const folder = path.resolve(outputFolder);
	const resolved = path.resolve(folder, ...file.components);
	return isInside(folder, resolved) ? resolved : null;
}

/** Absolute paths of a torrent's files; a path leading out of its folder is left out. */
export function torrentFilePaths(details: RqbitTorrentDetails): string[] {
	return (details.files ?? []).flatMap(
		(file) => torrentFilePath(details.output_folder, file) ?? [],
	);
}

/** Whether one torrent's folder is, or lies inside, the other's: only then can they share files. */
export function foldersOverlap(a: string, b: string): boolean {
	const [left, right] = [path.resolve(a), path.resolve(b)];
	return left === right || isInside(left, right) || isInside(right, left);
}

function errorCode(error: unknown): unknown {
	return error instanceof Error && "code" in error ? error.code : undefined;
}

/**
 * Deletes files, then the folders below `folder` they leave empty. A missing
 * file is fine; any other failure is returned, and does not stop the rest.
 */
export async function deleteFiles(
	fs: FileSystem,
	folder: string,
	files: string[],
): Promise<unknown[]> {
	const root = path.resolve(folder);
	const errors: unknown[] = [];
	const dirs = new Set<string>();
	for (const file of files) {
		if (!isInside(root, file)) continue;
		try {
			await fs.unlink(file);
		} catch (error) {
			if (errorCode(error) !== "ENOENT") {
				errors.push(error);
				continue;
			}
		}
		for (
			let dir = path.dirname(file);
			isInside(root, dir);
			dir = path.dirname(dir)
		) {
			dirs.add(dir);
		}
	}
	// Deepest first, so that a parent is empty by its turn.
	for (const dir of [...dirs].sort((a, b) => b.length - a.length)) {
		await fs.rmdir(dir).catch(() => undefined);
	}
	return errors;
}
