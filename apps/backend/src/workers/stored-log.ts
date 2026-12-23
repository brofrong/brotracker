import type { WorkerLogLine } from "./workers.types";

/**
 * Log lines of a stored run. `appendLog` passes JSON text as a jsonb parameter
 * and the driver encodes it again, so each append is stored as a string that
 * holds a one-line array. Plain line objects are read as they are.
 */
export function readStoredLog(
	stored: readonly (WorkerLogLine | string)[] | null,
): WorkerLogLine[] {
	return (stored ?? []).flatMap((entry) =>
		typeof entry === "string" ? (JSON.parse(entry) as WorkerLogLine[]) : entry,
	);
}
