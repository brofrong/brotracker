import { describe, expect, it } from "vitest";

import { bpsToMb, mbToBps, mbToBpsPreserving } from "./speed-limit";

describe("bpsToMb", () => {
	it("hides the float noise left by rounding to whole bytes", () => {
		expect(bpsToMb(mbToBps(0.2))).toBe(0.2);
	});

	it("keeps at most two decimals without trailing zeros", () => {
		expect(String(bpsToMb(1_000_000))).toBe("0.95");
		expect(String(bpsToMb(1_572_864))).toBe("1.5");
		expect(String(bpsToMb(10 * 1024 * 1024))).toBe("10");
	});

	it("never shows a set limit as zero", () => {
		expect(bpsToMb(1000)).toBe(0.01);
	});

	it("keeps an unlimited or zero value as is", () => {
		expect(bpsToMb(null)).toBeNull();
		expect(bpsToMb(0)).toBe(0);
	});
});

describe("mbToBps", () => {
	it("converts to whole bytes per second", () => {
		expect(mbToBps(0.2)).toBe(209_715);
		expect(mbToBps(null)).toBeNull();
	});
});

describe("mbToBpsPreserving", () => {
	const untouched = (loaded: number | null) =>
		mbToBpsPreserving(bpsToMb(loaded), loaded);

	it("keeps an off-grid limit when the field was not edited", () => {
		expect(untouched(131_072)).toBe(131_072);
		expect(untouched(1024)).toBe(1024);
	});

	it("converts an edited value", () => {
		expect(mbToBpsPreserving(0.2, 131_072)).toBe(209_715);
		expect(mbToBpsPreserving(1, null)).toBe(1_048_576);
		expect(mbToBpsPreserving(1, undefined)).toBe(1_048_576);
	});

	it("handles unlimited and zero", () => {
		expect(untouched(null)).toBeNull();
		expect(untouched(0)).toBe(0);
		expect(mbToBpsPreserving(null, 131_072)).toBeNull();
		expect(mbToBpsPreserving(0, 131_072)).toBe(0);
		expect(mbToBpsPreserving(null, undefined)).toBeNull();
	});
});
