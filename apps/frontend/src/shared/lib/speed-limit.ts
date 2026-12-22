/** The engine's limits are bytes/s; the forms edit them as MB/s (empty = unlimited). */
const BYTES_PER_MB = 1024 * 1024;

/** Rounded to 2 decimals for display; a set limit never rounds down to 0. */
export function bpsToMb(bps: number | null): number | null {
	if (bps == null || bps === 0) return bps;
	return Math.max(0.01, Math.round((bps / BYTES_PER_MB) * 100) / 100);
}

export function mbToBps(mb: number | null): number | null {
	return mb == null ? null : Math.round(mb * BYTES_PER_MB);
}

/**
 * The value to save: the loaded bytes/s while the field still shows it, so that
 * display rounding never rewrites a limit the user did not edit.
 */
export function mbToBpsPreserving(
	displayedMb: number | null,
	loadedBps: number | null | undefined,
): number | null {
	if (loadedBps !== undefined && displayedMb === bpsToMb(loadedBps)) {
		return loadedBps;
	}
	return mbToBps(displayedMb);
}
