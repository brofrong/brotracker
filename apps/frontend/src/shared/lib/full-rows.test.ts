import { describe, expect, it } from "vitest";

import { fullRows } from "./full-rows";

describe("fullRows", () => {
	it("holds back the row that is not complete yet", () => {
		expect(fullRows(20, 7, true)).toBe(14);
		expect(fullRows(21, 7, true)).toBe(21);
	});

	it("shows everything at the end of the list", () => {
		expect(fullRows(20, 7, false)).toBe(20);
	});

	it("shows everything when there is less than one row or no size yet", () => {
		expect(fullRows(3, 7, true)).toBe(3);
		expect(fullRows(20, 0, true)).toBe(20);
	});
});
