/** Torrent lifecycle state reported by the built-in engine. */
export type EngineStateKind =
	| "checking"
	| "downloading"
	| "stalled"
	| "seeding"
	| "paused"
	| "completed"
	| "error"
	| "metadata";

export const ENGINE_STATE_KINDS: readonly EngineStateKind[] = [
	"checking",
	"downloading",
	"stalled",
	"seeding",
	"paused",
	"completed",
	"error",
	"metadata",
];

const KNOWN_STATES = new Set<string>(ENGINE_STATE_KINDS);

function isKnownState(stateKind: string): stateKind is EngineStateKind {
	return KNOWN_STATES.has(stateKind);
}

/** Coarse status group used by the Torrents page filter. */
export type TransferBucket =
	"downloading" | "ready" | "seeding" | "paused" | "error";

export const TRANSFER_BUCKETS: readonly TransferBucket[] = [
	"downloading",
	"ready",
	"seeding",
	"paused",
	"error",
];

const BUCKET_BY_STATE: Record<EngineStateKind, TransferBucket> = {
	error: "error",
	paused: "paused",
	completed: "ready",
	seeding: "seeding",
	downloading: "downloading",
	stalled: "downloading",
	checking: "downloading",
	metadata: "downloading",
};

export function getTransferBucket(stateKind: string): TransferBucket {
	return isKnownState(stateKind) ? BUCKET_BY_STATE[stateKind] : "downloading";
}

export type TransferStatusDotVariant =
	"success" | "warning" | "error" | "accent" | "neutral";

const DOT_VARIANT_BY_STATE: Record<EngineStateKind, TransferStatusDotVariant> =
	{
		error: "error",
		paused: "neutral",
		completed: "success",
		seeding: "success",
		downloading: "accent",
		stalled: "warning",
		checking: "accent",
		metadata: "accent",
	};

/** States whose dot pulses: the engine is actively doing something with the torrent. */
const PULSING_STATES = new Set<EngineStateKind>([
	"downloading",
	"metadata",
	"checking",
]);

/** StatusDot color + pulse for an engine torrent state (pulse = data is moving). */
export function getTransferStatusDot(stateKind: string): {
	variant: TransferStatusDotVariant;
	isPulsing: boolean;
} {
	const known = isKnownState(stateKind) ? stateKind : null;
	return {
		variant: known ? DOT_VARIANT_BY_STATE[known] : "neutral",
		isPulsing: known ? PULSING_STATES.has(known) : false,
	};
}

/** i18n key (in the `transfers` namespace) for an engine state label. */
export function transferStateLabelKey(stateKind: string): `states.${string}` {
	return isKnownState(stateKind) ? `states.${stateKind}` : "states.unknown";
}

/** Whether the transfer shows as paused/stopped (actionable: resume). */
export function isTransferPaused(stateKind: string): boolean {
	return stateKind === "paused" || stateKind === "completed";
}

/** Whether the transfer has finished downloading (seeding or completed). */
export function isTransferReadyToWatch(stateKind: string): boolean {
	return stateKind === "seeding" || stateKind === "completed";
}

/** Optimistic state right after pausing: seeding torrents land on "completed", others on "paused". */
export function getOptimisticStoppedState(transfer: {
	stateKind: string;
}): EngineStateKind {
	return transfer.stateKind === "seeding" ? "completed" : "paused";
}

/** Optimistic state right after resuming: a finished torrent resumes into seeding, else downloading. */
export function getOptimisticStartedState(transfer: {
	stateKind: string;
}): EngineStateKind {
	return transfer.stateKind === "completed" ? "seeding" : "downloading";
}
