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
): Record<"downloading" | "error" | "ready" | "paused", T[]> {
	const inBuckets = (...buckets: TransferBucket[]) =>
		torrents.filter((torrent) => buckets.includes(bucketOf(torrent)));
	return {
		downloading: inBuckets("downloading"),
		error: inBuckets("error"),
		ready: inBuckets("ready", "seeding").sort(
			(left, right) => right.addedOn - left.addedOn,
		),
		paused: inBuckets("paused"),
	};
}
