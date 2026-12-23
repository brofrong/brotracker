import {
	type EngineStateKind,
	EngineUnavailableError,
} from "../engine/engine.types";
import type { SpeedSamplePoint } from "./home";

export type TransferPulse = {
	/** `null` = the engine is starting or down. */
	live: {
		downloadSpeed: number;
		uploadSpeed: number;
		downloading: number;
		seeding: number;
	} | null;
	/** Traffic since the UTC day began; `null` = unknown (no snapshot for yesterday or today). */
	today: { downloadedBytes: number; uploadedBytes: number } | null;
	/** Last minutes of speed readings, oldest first. */
	recentSpeeds: SpeedSamplePoint[];
};

export type TransferPulseDeps = {
	getSpeeds: () => Promise<{ downloadSpeed: number; uploadSpeed: number }>;
	listStates: () => Promise<EngineStateKind[]>;
	getToday: () => Promise<TransferPulse["today"]>;
	getRecentSpeeds: () => Promise<SpeedSamplePoint[]>;
};

const DOWNLOADING = new Set<EngineStateKind>([
	"downloading",
	"stalled",
	"metadata",
	"checking",
]);

/** The few numbers behind Home's transfer strip. Cheap enough to poll. */
export function createTransferPulse(deps: TransferPulseDeps) {
	async function readLive(): Promise<TransferPulse["live"]> {
		try {
			const [speeds, states] = await Promise.all([
				deps.getSpeeds(),
				deps.listStates(),
			]);
			return {
				downloadSpeed: speeds.downloadSpeed,
				uploadSpeed: speeds.uploadSpeed,
				downloading: states.filter((state) => DOWNLOADING.has(state)).length,
				seeding: states.filter((state) => state === "seeding").length,
			};
		} catch (error) {
			if (error instanceof EngineUnavailableError) {
				return null;
			}
			throw error;
		}
	}

	return async (): Promise<TransferPulse> => {
		const [live, today, recentSpeeds] = await Promise.all([
			readLive(),
			deps.getToday().catch(() => null),
			deps.getRecentSpeeds().catch(() => []),
		]);
		return { live, today, recentSpeeds };
	};
}
