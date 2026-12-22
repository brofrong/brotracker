export type CounterState = {
	totalDownloaded: number;
	totalUploaded: number;
	lastSessionDownloaded: number;
	lastSessionUploaded: number;
};

/**
 * Accumulates one direction of an rqbit session counter into the all-time
 * total. rqbit's session counters reset to 0 whenever the process restarts,
 * so a drop from the previous reading can't be a real negative transfer —
 * it means rqbit restarted and `session` is itself the amount transferred
 * since that restart.
 */
function accumulateDirection(
	totalSoFar: number,
	lastSession: number,
	session: number,
): { total: number; lastSession: number } {
	const delta = session >= lastSession ? session - lastSession : session;
	return { total: totalSoFar + delta, lastSession: session };
}

export function accumulateCounters(
	prev: CounterState,
	session: { downloaded: number; uploaded: number },
): CounterState {
	const downloaded = accumulateDirection(
		prev.totalDownloaded,
		prev.lastSessionDownloaded,
		session.downloaded,
	);
	const uploaded = accumulateDirection(
		prev.totalUploaded,
		prev.lastSessionUploaded,
		session.uploaded,
	);

	return {
		totalDownloaded: downloaded.total,
		totalUploaded: uploaded.total,
		lastSessionDownloaded: downloaded.lastSession,
		lastSessionUploaded: uploaded.lastSession,
	};
}
