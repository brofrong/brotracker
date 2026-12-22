import { describe, expect, it } from "vitest";

import { hasEngineActions } from "./qb-migration-items";

describe("hasEngineActions", () => {
	it("offers Start/Remove for partial items, which are in the engine", () => {
		expect(hasEngineActions("partial")).toBe(true);
	});

	it("offers nothing for missing items, which were never added to the engine", () => {
		expect(hasEngineActions("missing")).toBe(false);
	});

	it("offers nothing for any other status", () => {
		for (const status of [
			"pending",
			"running",
			"done",
			"failed",
			"skipped",
		] as const) {
			expect(hasEngineActions(status)).toBe(false);
		}
	});
});
