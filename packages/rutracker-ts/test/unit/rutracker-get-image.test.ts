import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import axios from "axios";
import iconv from "iconv-lite";
import { ok } from "neverthrow";

import { rutrackerGetImage } from "../../src/tracker/search-engine/rutracker/get-image";
import { createFileStore } from "../../src/tracker/storage/file-store";
import type { RutrackerOptions } from "../../src/tracker/tracker-interface";

const FAR_FUTURE = Math.floor(Date.now() / 1000) + 3600;
const POSTER = "https://i.fastpic.org/big/2024/0101/ab/cover.jpg";

const topic = (body: string) =>
	`<html><body><div id="page_container"><div id="page_content"><div class="post_body">${body}</div></div></div></body></html>`;

async function loggedInOptions(): Promise<RutrackerOptions> {
	const dir = mkdtempSync(join(tmpdir(), "rutracker-image-"));
	const fileStore = createFileStore(join(dir, "store.json"));
	await fileStore.write({
		cfClearance: { name: "cf_clearance", value: "cf", expires: FAR_FUTURE },
		sessionCookies: [
			{ name: "bb_session", value: "0-1-live", expires: FAR_FUTURE },
		],
		userAgent: "test-agent",
		updatedAt: null,
	});
	return { auth: { login: "u", password: "p" }, fileStore, proxyAgent: null };
}

function serve(html: string) {
	spyOn(axios, "get").mockImplementation((async () => ({
		status: 200,
		headers: {},
		data: iconv.encode(html, "windows-1251"),
	})) as never);
}

afterEach(() => {
	(axios.get as unknown as { mockRestore?: () => void }).mockRestore?.();
});

describe("rutrackerGetImage", () => {
	test("takes the first image of the topic", async () => {
		serve(
			topic(
				`<var class="postImg postImgAligned img-right" title="${POSTER}">&#10;</var><var class="postImg" title="https://i.test/screenshot.png"></var>`,
			),
		);
		expect(
			await rutrackerGetImage("rutracker:5", await loggedInOptions()),
		).toEqual(ok(POSTER));
	});

	test("finds it when unclosed tags break the page structure", async () => {
		serve(
			topic(
				`<var class="postImg" title="${POSTER}"></var><span><li><b>Год:</b> <span><b>2024</b></span><li><b>Жанр:</b></div></span>`,
			),
		);
		expect(
			await rutrackerGetImage("rutracker:5", await loggedInOptions()),
		).toEqual(ok(POSTER));
	});

	test("says so when the topic has no image", async () => {
		serve(topic("только текст"));
		const result = await rutrackerGetImage(
			"rutracker:5",
			await loggedInOptions(),
		);
		expect(result._unsafeUnwrapErr().message).toContain("No image found");
	});
});
