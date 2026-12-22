type MigrationItemStatus =
	"pending" | "running" | "done" | "partial" | "missing" | "failed" | "skipped";

/**
 * Whether a finished migration row gets the per-item Start/Remove engine actions. Only `partial`
 * items were added to the engine (paused after the check); `missing` items never reach it, so
 * starting or removing them would fail. They stay listed with their «data not found» status.
 */
export function hasEngineActions(status: MigrationItemStatus): boolean {
	return status === "partial";
}
