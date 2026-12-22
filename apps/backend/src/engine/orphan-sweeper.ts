export type OrphanSweeperOptions = {
	/** Consecutive `observe` calls a hash must be missing from the client's list before it's eligible for deletion. */
	minAbsentLists: number;
	/** The engine must have been `ready` for at least this long before an absent hash is deleted, so a fresh restart (which starts empty) doesn't sweep every known torrent before rqbit has had a chance to report them. */
	minReadyAgeMs: number;
};

/**
 * Tracks, across calls, how many consecutive times each known torrent has been missing from
 * rqbit's live list. A hash that disappears could be a legitimate removal that happened outside
 * brotracker (or a transient rqbit hiccup); requiring several consecutive absences plus some
 * engine uptime filters out both before `engine.listTorrents()` deletes its meta row.
 */
export function createOrphanSweeper(options: OrphanSweeperOptions): {
	observe(
		presentHashes: Set<string>,
		knownHashes: string[],
		readySinceMs: number,
		nowMs: number,
	): string[];
	/** Clears all tracked absence counts, e.g. when the engine has just (re)become ready. */
	reset(): void;
} {
	const absentCounts = new Map<string, number>();

	return {
		observe(presentHashes, knownHashes, readySinceMs, nowMs) {
			const known = new Set(knownHashes);
			for (const hash of absentCounts.keys()) {
				if (!known.has(hash)) {
					absentCounts.delete(hash);
				}
			}

			const toDelete: string[] = [];
			const readyAgeMs = nowMs - readySinceMs;

			for (const hash of knownHashes) {
				if (presentHashes.has(hash)) {
					absentCounts.delete(hash);
					continue;
				}

				const count = (absentCounts.get(hash) ?? 0) + 1;
				absentCounts.set(hash, count);

				if (
					count >= options.minAbsentLists &&
					readyAgeMs >= options.minReadyAgeMs
				) {
					toDelete.push(hash);
				}
			}

			return toDelete;
		},

		reset() {
			absentCounts.clear();
		},
	};
}
