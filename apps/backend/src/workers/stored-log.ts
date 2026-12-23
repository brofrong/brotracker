import type { WorkerLogLine } from "./workers.types";

/**
 * Log lines of a stored run. Runs saved up to v1.3.0 hold each append as a
 * JSON string with a one-line array inside (the driver encoded it twice);
 * newer ones hold plain line objects.
 */
export function readStoredLog(
	stored: readonly (WorkerLogLine | string)[] | null,
): WorkerLogLine[] {
	return (stored ?? []).flatMap((entry) =>
		typeof entry === "string" ? (JSON.parse(entry) as WorkerLogLine[]) : entry,
	);
}
