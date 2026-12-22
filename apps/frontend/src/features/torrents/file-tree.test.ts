import { describe, expect, it } from "vitest";

import {
	buildTree,
	dirState,
	type FileNode,
	quickSelect,
	selectedBytes,
	toggleDir,
	type TorrentFile,
} from "./file-tree";

function file(
	index: number,
	path: string,
	extra: Partial<TorrentFile> = {},
): TorrentFile {
	return {
		index,
		path: path.split("/"),
		length: 100,
		playable: path.endsWith(".mkv"),
		isSample: false,
		...extra,
	};
}

const files = [
	file(0, "readme.srt", { length: 1 }),
	file(1, "Show/S1/E10.mkv", { length: 10 }),
	file(2, "Show/S1/E2.mkv", { length: 2, progressBytes: 2 }),
	file(3, "Show/sample.mkv", { length: 4, isSample: true }),
	// index 4 is a hidden pad file
	file(5, "Extras/a.mkv", { length: 8 }),
];

function dir(nodes: FileNode[], name: string) {
	const found = nodes.find((node) => node.name === name);
	if (found?.kind !== "dir") throw new Error(`no dir ${name}`);
	return found;
}

describe("buildTree", () => {
	it("puts directories first and sorts names naturally", () => {
		const tree = buildTree(files);
		expect(tree.map((node) => node.name)).toEqual([
			"Extras",
			"Show",
			"readme.srt",
		]);
		const season = dir(dir(tree, "Show").children, "S1");
		expect(season.children.map((node) => node.name)).toEqual([
			"E2.mkv",
			"E10.mkv",
		]);
	});

	it("sums directory sizes and keeps the engine's file indices", () => {
		const show = dir(buildTree(files), "Show");
		expect(show.length).toBe(16);
		const season = dir(show.children, "S1");
		expect(season.path).toBe("Show/S1");
		expect(season.children[0]).toEqual({
			kind: "file",
			index: 2,
			name: "E2.mkv",
			length: 2,
			playable: true,
			isSample: false,
			progressBytes: 2,
		});
		expect(season.children[1]).toMatchObject({ index: 1, progressBytes: 0 });
	});

	it("does not collapse a single top-level directory", () => {
		expect(buildTree([file(0, "Only/a.mkv")])).toMatchObject([
			{ kind: "dir", name: "Only" },
		]);
	});
});

describe("dirState and toggleDir", () => {
	const show = dir(buildTree(files), "Show");

	it.each([
		[[1, 2, 3], "checked"],
		[[0, 5], "unchecked"],
		[[2], "mixed"],
	] as const)("selected %j → %s", (selected, expected) => {
		expect(dirState(show, new Set(selected))).toBe(expected);
	});

	it.each([
		["mixed", [0, 2], [0, 1, 2, 3]],
		["unchecked", [0], [0, 1, 2, 3]],
		["checked", [0, 1, 2, 3], [0]],
	])("toggles a %s directory", (_state, before, after) => {
		const selected = new Set(before);
		expect([...toggleDir(show, selected)].sort((a, b) => a - b)).toEqual(after);
		expect([...selected]).toEqual(before);
	});
});

describe("quickSelect", () => {
	it.each([
		["video", [1, 2, 5]],
		["noSamples", [0, 1, 2, 5]],
		["all", [0, 1, 2, 3, 5]],
		["none", []],
	] as const)("%s", (mode, expected) => {
		expect([...quickSelect(files, mode)]).toEqual(expected);
	});
});

describe("selectedBytes", () => {
	it("sums the selected files by their index", () => {
		expect(selectedBytes(files, new Set([1, 5]))).toBe(18);
		expect(selectedBytes(files, new Set())).toBe(0);
	});
});
