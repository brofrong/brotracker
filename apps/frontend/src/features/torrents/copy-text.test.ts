import { afterEach, describe, expect, test, vi } from "vitest";

import { copyPendingText } from "./copy-text";

afterEach(() => vi.unstubAllGlobals());

class FakeClipboardItem {
	constructor(readonly items: Record<string, Promise<Blob>>) {}
}

describe("copyPendingText", () => {
	test("calls clipboard.write before the text has arrived", async () => {
		let written = "";
		const write = vi.fn(async ([item]: FakeClipboardItem[]) => {
			written = await (await item!.items["text/plain"]!).text();
		});
		vi.stubGlobal("ClipboardItem", FakeClipboardItem);
		vi.stubGlobal("navigator", { clipboard: { write } });
		const { promise, resolve } = Promise.withResolvers<string>();

		const done = copyPendingText(promise);
		expect(write).toHaveBeenCalledTimes(1);
		resolve("http://link");
		await done;
		expect(written).toBe("http://link");
	});

	test("falls back to writeText without ClipboardItem", async () => {
		const writeText = vi.fn(async () => {});
		vi.stubGlobal("ClipboardItem", undefined);
		vi.stubGlobal("navigator", { clipboard: { writeText } });

		await copyPendingText(Promise.resolve("http://link"));
		expect(writeText).toHaveBeenCalledWith("http://link");
	});
});
