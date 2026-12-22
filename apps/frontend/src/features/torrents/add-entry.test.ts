// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { magnetFromPaste, torrentFilesFromDataTransfer } from "./add-entry";

const hex = "ABCDEF0123456789ABCDEF0123456789ABCDEF01";
const base32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const magnet = `magnet:?xt=urn:btih:${hex}&dn=Some+Name`;
const prefix = "magnet:?xt=urn:btih:";

describe("magnetFromPaste", () => {
	it.each(["input", "textarea", "select"])("ignores a paste into %s", (tag) => {
		expect(magnetFromPaste(document.createElement(tag), magnet)).toBeNull();
	});

	it("ignores a paste into contenteditable content", () => {
		const editor = document.createElement("section");
		editor.setAttribute("contenteditable", "true");
		const inner = editor.appendChild(document.createElement("p"));
		expect(magnetFromPaste(editor, magnet)).toBeNull();
		expect(magnetFromPaste(inner, magnet)).toBeNull();
	});

	it.each([
		["a magnet", ` ${magnet}\n`, magnet],
		["a hex hash", `  ${hex} `, `${prefix}${hex.toLowerCase()}`],
		["a base32 hash", base32, `${prefix}${base32}`],
	])("accepts %s", (_case, text, expected) => {
		expect(magnetFromPaste(document.body, text)).toBe(expected);
		expect(magnetFromPaste(null, text)).toBe(expected);
	});

	it.each([
		"",
		"hello",
		"https://example.com/file.torrent",
		prefix,
		`${prefix}nothash`,
		hex.slice(1),
		`${hex}0`,
		base32.replace("A", "1"),
		`see ${magnet}`,
		`${magnet}\n${magnet}`,
	])("rejects %j", (text) => {
		expect(magnetFromPaste(document.body, text)).toBeNull();
	});
});

describe("torrentFilesFromDataTransfer", () => {
	it("keeps only .torrent files", () => {
		const files = ["a.txt", "b.torrent", "C.TORRENT", "d.torrent.zip"].map(
			(name) => new File([], name),
		);
		expect(
			torrentFilesFromDataTransfer({ files }).map((file) => file.name),
		).toEqual(["b.torrent", "C.TORRENT"]);
	});
});
