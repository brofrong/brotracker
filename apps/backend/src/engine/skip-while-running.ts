/**
 * Wraps an async tick so a call made while the previous one is still running is skipped
 * (resolves to `false`) instead of starting a second, overlapping run. Used by the 2 s torrent
 * poller: if rqbit is slow, ticks must not pile up on top of each other.
 */
export function skipWhileRunning(
	tick: () => Promise<void>,
): () => Promise<boolean> {
	let running = false;
	return async () => {
		if (running) {
			return false;
		}
		running = true;
		try {
			await tick();
			return true;
		} finally {
			running = false;
		}
	};
}
