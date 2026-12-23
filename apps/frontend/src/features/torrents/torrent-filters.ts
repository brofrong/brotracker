import {
	getTransferBucket,
	TRANSFER_BUCKETS,
	type TransferBucket,
} from "#/shared/lib/transfer-status";
import type { LiveTransfer } from "#/shared/lib/trpc-subscription";

export type StatusBucket = "all" | TransferBucket;

export type FilterableTorrent = Pick<
	LiveTransfer,
	"name" | "stateKind" | "folderPresetId" | "tracker"
>;

export interface TorrentFilters {
	bucket: StatusBucket;
	search: string;
	/** `null` means any folder preset. */
	presetId: string | null;
	/** `null` means any; "manual" means added without a tracker. */
	tracker: "rutracker" | "kinozal" | "manual" | null;
}

export function bucketOf(
	torrent: Pick<FilterableTorrent, "stateKind">,
): TransferBucket {
	return getTransferBucket(torrent.stateKind);
}

export function countBuckets(
	torrents: readonly Pick<FilterableTorrent, "stateKind">[],
): Record<StatusBucket, number> {
	const counts = { all: torrents.length } as Record<StatusBucket, number>;
	for (const bucket of TRANSFER_BUCKETS) {
		counts[bucket] = 0;
	}
	for (const torrent of torrents) {
		counts[bucketOf(torrent)] += 1;
	}
	return counts;
}

/** Release names use dots and underscores where a person types spaces. */
function normalize(text: string): string {
	return text.toLowerCase().replace(/[._]/g, " ");
}

export function matchesSearch(
	torrent: Pick<FilterableTorrent, "name">,
	query: string,
): boolean {
	return normalize(torrent.name).includes(normalize(query.trim()));
}

export function applyFilters<T extends FilterableTorrent>(
	torrents: readonly T[],
	{ bucket, search, presetId, tracker }: TorrentFilters,
): T[] {
	return torrents.filter(
		(torrent) =>
			(bucket === "all" || bucketOf(torrent) === bucket) &&
			(presetId === null || torrent.folderPresetId === presetId) &&
			(tracker === null || (torrent.tracker ?? "manual") === tracker) &&
			matchesSearch(torrent, search),
	);
}

/** Total live download/upload speed over a torrent list, bytes/s. */
export function sumSpeeds(
	torrents: readonly { downloadSpeed: number; uploadSpeed: number }[],
): { downloadSpeed: number; uploadSpeed: number } {
	return torrents.reduce(
		(acc, torrent) => ({
			downloadSpeed: acc.downloadSpeed + torrent.downloadSpeed,
			uploadSpeed: acc.uploadSpeed + torrent.uploadSpeed,
		}),
		{ downloadSpeed: 0, uploadSpeed: 0 },
	);
}

/** When the whole list is done: the longest known ETA, seconds. */
export function maxEta(
	torrents: readonly { etaSeconds: number | null }[],
): number | null {
	const known = torrents.flatMap((torrent) => torrent.etaSeconds ?? []);
	return known.length > 0 ? Math.max(...known) : null;
}

/**
 * The simple view's groups under «All»; every torrent lands in exactly one.
 * The engine seeds whatever it finishes, so "ready" means finished either way.
 */
export function groupForSimpleView<
	T extends Pick<FilterableTorrent, "stateKind"> & { addedOn: number },
>(
	torrents: readonly T[],
	/** The list comes in the order the person picked: keep it. */
	isSorted = false,
): Record<"downloading" | "error" | "ready" | "paused", T[]> {
	const inBuckets = (...buckets: TransferBucket[]) =>
		torrents.filter((torrent) => buckets.includes(bucketOf(torrent)));
	const ready = inBuckets("ready", "seeding");
	return {
		downloading: inBuckets("downloading"),
		error: inBuckets("error"),
		ready: isSorted
			? ready
			: ready.sort((left, right) => right.addedOn - left.addedOn),
		paused: inBuckets("paused"),
	};
}

/** Detailed table columns, in table order. */
const COLUMN_IDS = [
	"name",
	"state",
	"progress",
	"size",
	"downloadSpeed",
	"uploadSpeed",
	"eta",
	"addedOn",
	"savePath",
	"actions",
] as const;

export type ColumnId = (typeof COLUMN_IDS)[number];
export type OptionalColumnId = Exclude<ColumnId, "name" | "progress">;

const isOptionalColumn = (id: ColumnId): id is OptionalColumnId =>
	id !== "name" && id !== "progress";

export const OPTIONAL_COLUMN_IDS: readonly OptionalColumnId[] =
	COLUMN_IDS.filter(isOptionalColumn);

const COLUMNS_STORAGE_KEY = "brotracker.torrents.columns";

/** Known ids in table order, with name and progress always among them. */
export function normalizeColumns(ids: readonly unknown[]): ColumnId[] {
	return COLUMN_IDS.filter((id) => !isOptionalColumn(id) || ids.includes(id));
}

/**
 * The visible columns, in table order. Name and progress are always there;
 * everything is shown when nothing is stored or the value is unreadable.
 */
export function loadColumns(
	storage: Pick<Storage, "getItem"> | null,
): ColumnId[] {
	try {
		const stored: unknown = JSON.parse(
			storage?.getItem(COLUMNS_STORAGE_KEY) ?? "null",
		);
		if (Array.isArray(stored)) {
			return normalizeColumns(stored);
		}
	} catch {
		// Unreadable storage or a broken value: show everything.
	}
	return [...COLUMN_IDS];
}

export function saveColumns(
	storage: Pick<Storage, "setItem"> | null,
	columns: readonly ColumnId[],
): void {
	try {
		storage?.setItem(
			COLUMNS_STORAGE_KEY,
			JSON.stringify(columns.filter(isOptionalColumn)),
		);
	} catch {
		// Private mode or a full quota: the choice just isn't remembered.
	}
}

/** The columns to show after a change; remembering them is best effort. */
export function applyColumns(
	storage: Pick<Storage, "setItem"> | null,
	ids: readonly ColumnId[],
): ColumnId[] {
	const columns = normalizeColumns(ids);
	saveColumns(storage, columns);
	return columns;
}

/**
 * The selected torrents that search and chips still show. Bulk actions use only these, so
 * nothing is paused or deleted out of sight; the hidden ones stay selected and come back
 * with the filter cleared.
 */
export function visibleSelection(
	selected: ReadonlySet<string>,
	visible: readonly { id: string }[],
): string[] {
	const shown = new Set(visible.map((torrent) => torrent.id));
	return [...selected].filter((id) => shown.has(id));
}
