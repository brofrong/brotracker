import { describe, expect, test } from "vitest";

import { readyPlayableFiles } from "./watch-files";

function file(index: number, path: string, patch = {}) {
	return {
		index,
		path: path.split("/"),
		length: 100,
		progressBytes: 100,
		included: true,
		playable: true,
		isSample: false,
		...patch,
	};
}

describe("readyPlayableFiles", () => {
	test("keeps only complete, included, playable, non-sample files", () => {
		const files = [
			file(0, "ok.mkv"),
			file(1, "partial.mkv", { progressBytes: 99 }),
			file(2, "skipped.mkv", { included: false }),
			file(3, "readme.txt", { playable: false }),
			file(4, "sample.mkv", { isSample: true }),
		];
		expect(readyPlayableFiles(files).map((f) => f.index)).toEqual([0]);
	});

	test("orders by path naturally and keeps engine indices", () => {
		const files = [
			file(0, "Show/S2/E1.mkv"),
			file(1, "Show/S1/E10.mkv"),
			file(2, "Show/S1/E2.mkv"),
		];
		expect(readyPlayableFiles(files).map((f) => f.index)).toEqual([2, 1, 0]);
	});
});
