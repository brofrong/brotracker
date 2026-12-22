import { describe, expect, test } from "vitest";

import { freedBytes, hasLinkedTitle } from "./delete-targets";

describe("freedBytes", () => {
	test("sums the bytes on disk of every target", () => {
		expect(
			freedBytes([{ downloadedBytes: 100 }, { downloadedBytes: 23 }]),
		).toBe(123);
	});

	test("is zero without targets", () => {
		expect(freedBytes([])).toBe(0);
	});
});

describe("hasLinkedTitle", () => {
	const targets = [{ id: "a" }, { id: "b" }];

	test("is true when any target is linked", () => {
		expect(hasLinkedTitle(targets, { b: "tmdb:tv:1" })).toBe(true);
	});

	test("is false when only other torrents are linked", () => {
		expect(hasLinkedTitle(targets, { c: "tmdb:tv:1" })).toBe(false);
	});

	test("is false while links are not loaded", () => {
		expect(hasLinkedTitle(targets, undefined)).toBe(false);
	});
});
