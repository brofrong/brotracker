import { describe, expect, it } from "vitest";

import {
	type CleanupItem,
	groupCleanup,
	seasonRanges,
	totalBytes,
} from "./cleanup-view";

const item = (
	hash: string,
	overrides: Partial<CleanupItem> = {},
): CleanupItem => ({
	hash,
	name: hash,
	kind: "films",
	title: hash,
	year: null,
	seasons: [],
	bytes: 100,
	lastActivityAt: 0,
	availableAt: 0,
	isUnfinished: false,
	isKept: false,
	isReady: true,
	...overrides,
});
const hashes = (items: CleanupItem[]) => items.map(({ hash }) => hash);

describe("groupCleanup", () => {
	const items = [
		item("kept", { isKept: true }),
		item("a"),
		item("late", { isReady: false, availableAt: 9 }),
		item("b"),
		item("soon", { isReady: false, availableAt: 5 }),
		item("c"),
	];

	it("puts first as many as the wanted space takes", () => {
		const groups = groupCleanup({ items, freeBytes: 150, minFreeBytes: 300 });
		expect(hashes(groups.next)).toEqual(["a", "b"]);
		expect(hashes(groups.ready)).toEqual(["c"]);
		expect(hashes(groups.kept)).toEqual(["kept"]);
		expect(hashes(groups.early)).toEqual(["soon", "late"]);
		expect(totalBytes(groups.next)).toBe(200);
		expect(groups.stillMissing).toBe(0);
	});

	it("tells when even everything ready is not enough", () => {
		const groups = groupCleanup({ items, freeBytes: 0, minFreeBytes: 1000 });
		expect(hashes(groups.next)).toEqual(["a", "b", "c"]);
		expect(groups.stillMissing).toBe(700);
	});

	it("nothing has to go with enough space, or not knowing it", () => {
		for (const freeBytes of [300, null]) {
			const groups = groupCleanup({ items, freeBytes, minFreeBytes: 300 });
			expect(groups.next).toEqual([]);
			expect(hashes(groups.ready)).toEqual(["a", "b", "c"]);
		}
	});
});

describe("seasonRanges", () => {
	it("joins seasons in a row", () => {
		expect(seasonRanges([1])).toBe("1");
		expect(seasonRanges([1, 2, 3])).toBe("1–3");
		expect(seasonRanges([1, 3, 4])).toBe("1, 3–4");
	});
});
