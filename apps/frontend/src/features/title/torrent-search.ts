import { parseTorrentId } from "@brotracker/rutracker-ts/tracker/torrent-id";

export type SearchBy = "original" | "locale";

export const SEARCH_BY_STORAGE_KEY = "brotracker.title.searchBy";

type TitleNames = {
	name: string | null;
	originalName: string | null;
};

const LATIN_OR_CYRILLIC_LETTER = /[\p{Script=Latin}\p{Script=Cyrillic}]/u;

/**
 * The original name when it can be searched on the trackers. Release titles
 * there are Latin/Cyrillic, so an original in Korean, Japanese, Hindi, ... (no
 * Latin or Cyrillic letter at all) finds nothing and counts as unavailable.
 */
function searchableOriginalName(meta: TitleNames): string | null {
	const originalName = meta.originalName?.trim();
	if (!originalName || !LATIN_OR_CYRILLIC_LETTER.test(originalName)) {
		return null;
	}
	return originalName;
}

/** Whether a searchable original name differs from the local name (worth offering a toggle). */
export function hasDistinctNames(meta: TitleNames): boolean {
	const name = meta.name?.trim();
	const originalName = searchableOriginalName(meta);
	if (!name || !originalName) {
		return false;
	}
	return name.toLowerCase() !== originalName.toLowerCase();
}

/** Picks the name to search by, falling back to the local name when the original is unavailable. */
export function searchNameFor(by: SearchBy, meta: TitleNames): string {
	if (by === "original") {
		const originalName = searchableOriginalName(meta);
		if (originalName) {
			return originalName;
		}
	}
	return meta.name ?? "";
}

/** Builds the initial torrent search query: season query for TV, name + year for films. */
export function buildTitleSearchQuery(input: {
	name: string;
	year: number | null;
	season: number | null;
	formatSeason: (name: string, season: number) => string;
}): string {
	const trimmed = input.name.trim();
	if (!trimmed) {
		return "";
	}
	if (input.season != null) {
		return input.formatSeason(trimmed, input.season);
	}
	if (input.year != null) {
		return `${trimmed} ${input.year}`;
	}
	return trimmed;
}

/** Splits torrent results into ones that match the title and ones that may belong to a different title. */
export function splitByMatch<T extends { matches: boolean }>(
	items: T[],
): { matched: T[]; others: T[] } {
	const matched: T[] = [];
	const others: T[] = [];
	for (const item of items) {
		if (item.matches) {
			matched.push(item);
		} else {
			others.push(item);
		}
	}
	return { matched, others };
}

export function loadSearchBy(storage: Pick<Storage, "getItem">): SearchBy {
	const value = storage.getItem(SEARCH_BY_STORAGE_KEY);
	return value === "locale" ? "locale" : "original";
}

export function saveSearchBy(
	storage: Pick<Storage, "setItem">,
	by: SearchBy,
): void {
	storage.setItem(SEARCH_BY_STORAGE_KEY, by);
}

/** `rutracker:1` and the legacy bare `1` are the same topic. */
function topicKey(topicId: string): string {
	try {
		const { source, rawId } = parseTorrentId(topicId);
		return `${source}:${rawId}`;
	} catch {
		return topicId;
	}
}

/** Engine transfers by the release they were added from. */
export function transfersByTorrentId<T extends { topicId: string | null }>(
	transfers: T[],
): Map<string, T> {
	const byId = new Map<string, T>();
	for (const transfer of transfers) {
		if (transfer.topicId !== null) {
			byId.set(topicKey(transfer.topicId), transfer);
		}
	}
	return byId;
}
