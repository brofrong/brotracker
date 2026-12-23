// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { isListInUse, NO_ROWS, updateRows } from "./live-rows";

const row = (torrentId: string, seeds = 0) => ({ torrentId, seeds });
const ids = (rows: { items: { torrentId: string }[] }) =>
	rows.items.map((item) => item.torrentId);

describe("updateRows", () => {
	it("follows the sorting while nobody uses the list", () => {
		const current = updateRows(NO_ROWS, [row("b")], false);
		const rows = updateRows(current, [row("a"), row("b")], false);

		expect(ids(rows)).toEqual(["a", "b"]);
		expect(rows.freshIds.size).toBe(0);
	});

	it("keeps rows in place while held: new ones go last, known ones update", () => {
		const current = updateRows(NO_ROWS, [row("b", 1), row("gone")], false);
		const rows = updateRows(current, [row("a"), row("b", 5)], true);

		expect(ids(rows)).toEqual(["b", "gone", "a"]);
		expect(rows.items[0]?.seeds).toBe(5);
		expect([...rows.freshIds]).toEqual(["a"]);
	});

	it("collects fresh rows of several trackers", () => {
		let rows = updateRows(NO_ROWS, [row("c")], false);
		rows = updateRows(rows, [row("b"), row("c")], true);
		rows = updateRows(rows, [row("a"), row("b"), row("c")], true);

		expect(ids(rows)).toEqual(["c", "b", "a"]);
		expect([...rows.freshIds]).toEqual(["b", "a"]);
	});

	it("has nothing fresh when the new rows belong at the end anyway", () => {
		const current = updateRows(NO_ROWS, [row("a")], false);
		const rows = updateRows(current, [row("a"), row("b")], true);

		expect(ids(rows)).toEqual(["a", "b"]);
		expect(rows.freshIds.size).toBe(0);
	});

	it("does not hold an empty list", () => {
		const rows = updateRows(NO_ROWS, [row("a")], true);
		expect(rows.freshIds.size).toBe(0);
	});
});

describe("isListInUse", () => {
	afterEach(() => {
		document.body.innerHTML = "";
	});

	function list(top: number, bottom: number) {
		const element = document.createElement("div");
		element.innerHTML = "<button>Download</button>";
		document.body.append(element);
		vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
			top,
			bottom,
		} as DOMRect);
		return element;
	}

	it("is in use while something in it has focus", () => {
		const element = list(5000, 6000);
		expect(isListInUse(element, 0)).toBe(false);
		element.querySelector("button")?.focus();
		expect(isListInUse(element, 0)).toBe(true);
	});

	it("is in use once its rows have been on screen for a while", () => {
		expect(isListInUse(list(100, 900), 500)).toBe(false);
		expect(isListInUse(list(100, 900), 5_000)).toBe(true);
	});

	it("is not in use off screen or before it exists", () => {
		expect(isListInUse(list(5000, 6000), 60_000)).toBe(false);
		expect(isListInUse(null, 60_000)).toBe(false);
	});
});
