import { describe, expect, test } from "bun:test";

import { isPadFile, isPlayable, isSample } from "./file-kinds";

describe("isPlayable", () => {
	test("matches video extensions case-insensitively", () => {
		expect(isPlayable(["S01", "E01.MKV"])).toBe(true);
		expect(isPlayable(["a.srt"])).toBe(false);
		expect(isPlayable(["mkv"])).toBe(false);
	});
});

describe("isSample", () => {
	test("a small file with a sample path component is a sample", () => {
		expect(isSample(["Sample", "x.mkv"], 50e6)).toBe(true);
		expect(isSample(["x-sample.mkv"], 50e6)).toBe(true);
	});

	test("a big file or a mere substring is not a sample", () => {
		expect(isSample(["x-sample.mkv"], 600e6)).toBe(false);
		expect(isSample(["Samples of War.mkv"], 50e6)).toBe(false);
	});
});

describe("isPadFile", () => {
	test("detects a .pad component or the padding attribute", () => {
		expect(isPadFile({ components: [".pad", "1024"] })).toBe(true);
		expect(
			isPadFile({ components: ["a"], attributes: { padding: true } }),
		).toBe(true);
		expect(
			isPadFile({ components: ["a"], attributes: { padding: false } }),
		).toBe(false);
	});
});
