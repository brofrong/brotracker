import { describe, expect, it } from "vitest";

import { bpsToMb, mbToBps } from "./speed-limit";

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
