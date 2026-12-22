import { describe, expect, test } from "vitest";

import {
	hasWatchCandidates,
	readyPlayableFiles,
	watchPollInterval,
} from "./watch-files";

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

describe("hasWatchCandidates", () => {
	test("needs an included playable non-sample file, downloaded or not", () => {
		expect(hasWatchCandidates([file(0, "a.mkv", { progressBytes: 0 })])).toBe(
			true,
		);
		expect(
			hasWatchCandidates([
				file(0, "a.mkv", { included: false }),
				file(1, "a.txt", { playable: false }),
				file(2, "sample.mkv", { isSample: true }),
			]),
		).toBe(false);
	});
});

describe("watchPollInterval", () => {
	const waiting = { files: [file(0, "a.mkv", { progressBytes: 0 })] };

	test("polls while the open menu waits for a first ready file", () => {
		expect(watchPollInterval(true, waiting)).toBe(5000);
	});

	test.each([
		["the menu is closed", false, waiting],
		["nothing is loaded yet", true, undefined],
		["the torrent is gone", true, null],
		["no file can become watchable", true, { files: [] }],
		["a file is ready", true, { files: [file(0, "a.mkv")] }],
	])("does not poll when %s", (_case, isOpen, data) => {
		expect(watchPollInterval(isOpen, data)).toBe(false);
	});
});
