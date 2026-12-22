import type { EngineStateKind } from "./engine.types";
import type { RqbitStats } from "./rqbit.types";

/** Download speed must sit at 0 for this long before a live, unfinished torrent is considered "stalled". */
export const STALL_AFTER_MS = 30_000;

/** Converts a rqbit speed (MiB/s) to the bytes/s our API reports. */
export function mibpsToBytes(mbps: number): number {
	return Math.round(mbps * 1024 * 1024);
}

export const STATE_LABELS: Record<EngineStateKind, string> = {
	checking: "Проверка",
	downloading: "Загрузка",
	stalled: "Простой",
	seeding: "Раздаётся",
	paused: "На паузе",
	completed: "Готово",
	error: "Ошибка",
	metadata: "Метаданные",
};

/**
 * Maps rqbit's torrent `stats` to our state machine.
 *
 * `zeroSpeedSinceMs` and `nowMs` are owned by the caller, which tracks how long a torrent's
 * download speed has been 0; this function is pure and makes no decision about that tracking.
 */
export function deriveStateKind(
	stats: RqbitStats | undefined,
	zeroSpeedSinceMs: number | null,
	nowMs: number,
): EngineStateKind {
	if (!stats) {
		return "metadata";
	}

	if (stats.state === "error" || stats.error != null) {
		return "error";
	}

	if (stats.state === "initializing") {
		return "checking";
	}

	if (stats.state === "paused") {
		return stats.finished ? "completed" : "paused";
	}

	// stats.state === "live"
	if (stats.finished) {
		return "seeding";
	}

	if (zeroSpeedSinceMs != null && nowMs - zeroSpeedSinceMs >= STALL_AFTER_MS) {
		return "stalled";
	}

	return "downloading";
}
