import { describe, expect, test } from "vitest";

import {
	ENGINE_STATE_KINDS,
	type EngineStateKind,
	getOptimisticStartedState,
	getOptimisticStoppedState,
	getTransferBucket,
	getTransferStatusDot,
	isTransferPaused,
	isTransferReadyToWatch,
	type TransferBucket,
	transferStateLabelKey,
} from "./transfer-status";

const BUCKET_BY_STATE: Record<EngineStateKind, TransferBucket> = {
	error: "error",
	paused: "paused",
	completed: "paused",
	seeding: "seeding",
	downloading: "downloading",
	stalled: "downloading",
	checking: "downloading",
	metadata: "downloading",
};

describe("getTransferBucket", () => {
	for (const state of ENGINE_STATE_KINDS) {
		test(`buckets "${state}" as "${BUCKET_BY_STATE[state]}"`, () => {
			expect(getTransferBucket(state)).toBe(BUCKET_BY_STATE[state]);
		});
	}

	test("falls back to downloading for an unknown state", () => {
		expect(getTransferBucket("totally-unknown")).toBe("downloading");
	});
});

describe("isTransferReadyToWatch", () => {
	test("seeding and completed are ready to watch", () => {
		expect(isTransferReadyToWatch("seeding")).toBe(true);
		expect(isTransferReadyToWatch("completed")).toBe(true);
	});

	test("every other state is not ready to watch", () => {
		for (const state of ENGINE_STATE_KINDS) {
			if (state === "seeding" || state === "completed") continue;
			expect(isTransferReadyToWatch(state)).toBe(false);
		}
	});
});

describe("isTransferPaused", () => {
	test("paused and completed read as paused (actionable: resume)", () => {
		expect(isTransferPaused("paused")).toBe(true);
		expect(isTransferPaused("completed")).toBe(true);
	});

	test("every other state is not paused", () => {
		for (const state of ENGINE_STATE_KINDS) {
			if (state === "paused" || state === "completed") continue;
			expect(isTransferPaused(state)).toBe(false);
		}
	});
});

describe("getTransferStatusDot", () => {
	test("pulses only for downloading, metadata and checking", () => {
		const pulsing = new Set<EngineStateKind>([
			"downloading",
			"metadata",
			"checking",
		]);
		for (const state of ENGINE_STATE_KINDS) {
			expect(getTransferStatusDot(state).isPulsing).toBe(pulsing.has(state));
		}
	});

	test("error state uses the error dot variant", () => {
		expect(getTransferStatusDot("error").variant).toBe("error");
	});
});

describe("transferStateLabelKey", () => {
	test("maps every known engine state to its own states.* key", () => {
		for (const state of ENGINE_STATE_KINDS) {
			expect(transferStateLabelKey(state)).toBe(`states.${state}`);
		}
	});

	test("falls back to states.unknown for an unrecognized state", () => {
		expect(transferStateLabelKey("something-else")).toBe("states.unknown");
	});
});

describe("getOptimisticStoppedState", () => {
	test("seeding stops into completed", () => {
		expect(getOptimisticStoppedState({ stateKind: "seeding" })).toBe(
			"completed",
		);
	});

	test("downloading stops into paused", () => {
		expect(getOptimisticStoppedState({ stateKind: "downloading" })).toBe(
			"paused",
		);
	});
});

describe("getOptimisticStartedState", () => {
	test("completed resumes into seeding", () => {
		expect(getOptimisticStartedState({ stateKind: "completed" })).toBe(
			"seeding",
		);
	});

	test("paused resumes into downloading", () => {
		expect(getOptimisticStartedState({ stateKind: "paused" })).toBe(
			"downloading",
		);
	});
});
