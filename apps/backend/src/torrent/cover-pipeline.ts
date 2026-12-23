import {
	parseTorrentId,
	type TrackerSource,
} from "@brotracker/rutracker-ts/tracker/torrent-id";

/** `none`: the topic has no picture. */
export type RemoteImage =
	{ status: "found"; url: string } | { status: "none" } | { status: "failed" };

export type CoverPipelineDeps = {
	/** Cached torrents only: `null` = no cover yet, absent = unknown torrent. */
	loadImageKeys: (torrentIds: string[]) => Promise<Map<string, string | null>>;
	resolveImage: (torrentId: string) => Promise<RemoteImage>;
	downloadBytes: (torrentId: string, url: string) => Promise<Uint8Array | null>;
	optimize: (bytes: Uint8Array) => Promise<Uint8Array>;
	putCover: (torrentId: string, bytes: Uint8Array) => Promise<string>;
	persistImageKey: (torrentId: string, key: string) => Promise<void>;
	publicUrl: (key: string) => string;
	now: () => number;
	onWarn: (message: string, context: Record<string, unknown>) => void;
};

export type CoverState =
	/** On its way: ask again in a moment. */
	| { status: "loading" }
	| { status: "ready"; url: string }
	/** Nothing to show, for now or at all. */
	| { status: "none" };

/** At once per tracker, so a slow one doesn't hold up the covers of others. */
const CONCURRENCY = 3;
/** Covers asked for long ago (pages the user left) are forgotten past this. */
const MAX_PENDING = 300;
const RETRY_FAILED_MS = 5 * 60_000;
const RETRY_NONE_MS = 24 * 60 * 60_000;

/**
 * Covers on demand. Each one costs a topic page plus an image download, and
 * RuTor lets only ~3 requests a second through, so covers are fetched for the
 * rows somebody looks at, latest request first.
 */
export function createCovers(deps: CoverPipelineDeps) {
	let pending: string[] = [];
	const running = new Map<string, TrackerSource>();
	/** Without a cover: not asked again until then. */
	const retryAt = new Map<string, number>();
	let waiters: (() => void)[] = [];

	/** Resolves to how long to leave the torrent alone; `null` = it has a cover. */
	async function fetchCover(torrentId: string): Promise<number | null> {
		try {
			const image = await deps.resolveImage(torrentId);
			if (image.status !== "found") {
				return image.status === "none" ? RETRY_NONE_MS : RETRY_FAILED_MS;
			}
			const bytes = await deps.downloadBytes(torrentId, image.url);
			if (!bytes) {
				return RETRY_FAILED_MS;
			}
			const key = await deps.putCover(torrentId, await deps.optimize(bytes));
			await deps.persistImageKey(torrentId, key);
			return null;
		} catch (err) {
			deps.onWarn("cover fetch: failed", {
				torrentId,
				err: err instanceof Error ? err.message : String(err),
			});
			return RETRY_FAILED_MS;
		}
	}

	function hasRoom(source: TrackerSource): boolean {
		let count = 0;
		for (const one of running.values()) {
			count += one === source ? 1 : 0;
		}
		return count < CONCURRENCY;
	}

	function pump(): void {
		pending = pending.filter((torrentId) => {
			const { source } = parseTorrentId(torrentId);
			if (!hasRoom(source)) {
				return true;
			}
			running.set(torrentId, source);
			void fetchCover(torrentId).then((leaveFor) => {
				running.delete(torrentId);
				if (leaveFor !== null) {
					retryAt.set(torrentId, deps.now() + leaveFor);
				}
				pump();
			});
			return false;
		});
		if (running.size === 0) {
			const ready = waiters;
			waiters = [];
			for (const resolve of ready) {
				resolve();
			}
		}
	}

	return {
		/** State of each cover now; missing ones start loading, first id first. */
		async request(torrentIds: string[]): Promise<Record<string, CoverState>> {
			const keys = await deps.loadImageKeys(torrentIds);
			const now = deps.now();
			for (const [torrentId, at] of retryAt) {
				if (at <= now) {
					retryAt.delete(torrentId);
				}
			}

			const states: Record<string, CoverState> = {};
			const wanted = new Set<string>();
			for (const torrentId of torrentIds) {
				const key = keys.get(torrentId);
				if (key) {
					states[torrentId] = { status: "ready", url: deps.publicUrl(key) };
				} else if (key === undefined || retryAt.has(torrentId)) {
					states[torrentId] = { status: "none" };
				} else {
					states[torrentId] = { status: "loading" };
					if (!running.has(torrentId)) {
						wanted.add(torrentId);
					}
				}
			}

			if (wanted.size > 0) {
				pending = [
					...wanted,
					...pending.filter((torrentId) => !wanted.has(torrentId)),
				].slice(0, MAX_PENDING);
				pump();
			}
			return states;
		},

		whenIdle(): Promise<void> {
			if (running.size === 0) {
				return Promise.resolve();
			}
			return new Promise((resolve) => {
				waiters.push(resolve);
			});
		},
	};
}
