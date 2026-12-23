export type StaleCacheOptions = {
	/** A value younger than this is served without touching the source. */
	ttlMs: number;
	/** Past `ttlMs` but younger than this, the old value is served while a refresh runs behind it. */
	maxStaleMs: number;
	/** Pause between background refreshes after one failed. */
	retryMs: number;
	now?: () => number;
};

type Entry<T> = { value: T; loadedAt: number; retryAt: number };

/**
 * In-memory stale-while-revalidate cache for slow external reads. Concurrent
 * callers of one key share a single load; a failed load is never remembered.
 */
export function createStaleCache<T>({
	ttlMs,
	maxStaleMs,
	retryMs,
	now = Date.now,
}: StaleCacheOptions) {
	const entries = new Map<string, Entry<T>>();
	const inFlight = new Map<string, Promise<T>>();

	function refresh(key: string, load: () => Promise<T>): Promise<T> {
		const running = inFlight.get(key);
		if (running) {
			return running;
		}
		const promise = load()
			.then((value) => {
				entries.set(key, { value, loadedAt: now(), retryAt: 0 });
				return value;
			})
			.finally(() => {
				inFlight.delete(key);
			});
		inFlight.set(key, promise);
		return promise;
	}

	return {
		async get(key: string, load: () => Promise<T>): Promise<T> {
			const entry = entries.get(key);
			const age = entry ? now() - entry.loadedAt : Number.POSITIVE_INFINITY;
			if (!entry || age >= maxStaleMs) {
				return refresh(key, load);
			}
			if (age >= ttlMs && now() >= entry.retryAt) {
				refresh(key, load).catch(() => {
					entry.retryAt = now() + retryMs;
				});
			}
			return entry.value;
		},
	};
}
