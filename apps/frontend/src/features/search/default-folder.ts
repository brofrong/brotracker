import type { ReleaseKind } from "./release-kind";

type Folder = { id: string; kind: "films" | "tv" | "other" };

/**
 * Folder to offer for a release: the first one of its kind. A game must not
 * land among films (Plex and the nightly check read those folders), so without
 * a fitting folder the user has to pick one.
 */
export function defaultFolderId(
	folders: readonly Folder[],
	kind: ReleaseKind,
): string | null {
	const wanted = kind === "films" || kind === "tv" ? kind : "other";
	return folders.find((folder) => folder.kind === wanted)?.id ?? null;
}
