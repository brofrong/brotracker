import { describe, expect, test } from "vitest";

import {
	canApplySelection,
	formatRatio,
	initialSelection,
	maskTrackerUrl,
	reconcileSelection,
} from "./panel-state";

describe("reconcileSelection", () => {
	test("keeps the same object while the included set is unchanged", () => {
		const state = initialSelection([0, 2]);

		expect(reconcileSelection(state, [2, 0])).toBe(state);
	});

	test("follows the server when there are no unapplied edits", () => {
		const next = reconcileSelection(initialSelection([0, 2]), [0]);

		expect([...next.selected]).toEqual([0]);
		expect(canApplySelection(next)).toBe(false);
	});

	test("keeps unapplied edits when the included set changes", () => {
		const edited = { ...initialSelection([0, 2]), selected: new Set([2]) };
		const next = reconcileSelection(edited, [0]);

		expect([...next.selected]).toEqual([2]);
		expect([...next.base]).toEqual([0]);
		expect(canApplySelection(next)).toBe(true);
	});

	test("is clean once the server reports the edited set", () => {
		const edited = { ...initialSelection([0, 2]), selected: new Set([2]) };

		expect(canApplySelection(reconcileSelection(edited, [2]))).toBe(false);
	});
});

describe("canApplySelection", () => {
	test("is off without changes and with nothing selected", () => {
		const state = initialSelection([0]);

		expect(canApplySelection(state)).toBe(false);
		expect(canApplySelection({ ...state, selected: new Set() })).toBe(false);
		expect(canApplySelection({ ...state, selected: new Set([0, 1]) })).toBe(
			true,
		);
	});
});

describe("maskTrackerUrl", () => {
	test.each([
		[
			"https://bt.t-ru.org/ann?pk=0123456789abcdef",
			"https://bt.t-ru.org/ann?…",
		],
		["http://bt.t-ru.org/ann?magnet", "http://bt.t-ru.org/ann?…"],
		[
			"udp://tracker.example:1337/announce",
			"udp://tracker.example:1337/announce",
		],
	])("hides the query of %s", (url, expected) => {
		expect(maskTrackerUrl(url)).toBe(expected);
	});
});

describe("formatRatio", () => {
	test("has two decimals", () => {
		expect(formatRatio(1500, 1000)).toBe("1.50");
		expect(formatRatio(0, 1000)).toBe("0.00");
	});

	test("is a dash for an unknown size", () => {
		expect(formatRatio(1500, 0)).toBe("—");
	});
});
