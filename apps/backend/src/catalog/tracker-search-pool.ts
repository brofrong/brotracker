export type DeadlineResult<T> = { done: true; value: T } | { done: false };

/** Resolve with the value if it settles within `ms`, otherwise report it as still running. */
export async function withDeadline<T>(
	promise: Promise<T>,
	ms: number | undefined,
): Promise<DeadlineResult<T>> {
	if (ms === undefined) {
		return { done: true, value: await promise };
	}
	let timer: ReturnType<typeof setTimeout> | undefined;
	const deadline = new Promise<DeadlineResult<T>>((resolve) => {
		timer = setTimeout(() => resolve({ done: false }), ms);
	});
	try {
		return await Promise.race([
			promise.then((value): DeadlineResult<T> => ({ done: true, value })),
			deadline,
		]);
	} finally {
		clearTimeout(timer);
	}
}

/** Settle with the promise, or reject once it has been running for `ms`. */
export async function rejectAfter<T>(
	promise: Promise<T>,
	ms: number,
): Promise<T> {
	const result = await withDeadline(promise, ms);
	if (!result.done) {
		throw new Error(`Tracker search timed out after ${ms / 1000}s`);
	}
	return result.value;
}

export type SearchPoolDeps = {
	/** How long a finished search answers repeated requests for the same key. */
	ttlMs: number;
	/** How long finished searches are kept for callers with a longer `ttlFor`. */
	retainMs?: number;
	now: () => number;
};

type PoolEntry<T> = {
	promise: Promise<T>;
	settled: { at: number; value: T } | null;
};

/**
 * Shares tracker searches by key: a repeated request joins the running search
 * (e.g. the UI polling a tracker that missed the deadline) or reuses its
 * result for `ttlMs` once it has finished. `task` must not reject.
 */
export function createSearchPool<T>(deps: SearchPoolDeps) {
	const retainMs = Math.max(deps.retainMs ?? 0, deps.ttlMs);
	const entries = new Map<string, PoolEntry<T>>();

	function isYoungerThan(entry: PoolEntry<T>, ms: number): boolean {
		return entry.settled === null || deps.now() - entry.settled.at < ms;
	}

	function prune(): void {
		for (const [key, entry] of entries) {
			if (!isYoungerThan(entry, retainMs)) {
				entries.delete(key);
			}
		}
	}

	return {
		/** `ttlFor` overrides `ttlMs` for this call, by what the search returned. */
		run(
			key: string,
			task: () => Promise<T>,
			ttlFor: (value: T) => number = () => deps.ttlMs,
		): Promise<T> {
			prune();
			const existing = entries.get(key);
			if (
				existing &&
				(existing.settled === null ||
					isYoungerThan(existing, ttlFor(existing.settled.value)))
			) {
				return existing.promise;
			}
			const entry: PoolEntry<T> = {
				promise: task().then((value) => {
					entry.settled = { at: deps.now(), value };
					return value;
				}),
				settled: null,
			};
			entries.set(key, entry);
			return entry.promise;
		},
	};
}
