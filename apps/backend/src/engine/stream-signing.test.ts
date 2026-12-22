import { describe, expect, test } from "bun:test";

import {
	deriveStreamKey,
	signedStreamUrl,
	signStream,
	STREAM_LINK_TTL_SEC,
	verifyStream,
} from "./stream-signing";

const KEY = deriveStreamKey("x".repeat(32));
const HASH = "ab".repeat(20);
const NOW = 1_800_000_000;

describe("stream signing", () => {
	test("a link lives for 12 hours", () => {
		expect(STREAM_LINK_TTL_SEC).toBe(12 * 60 * 60);
	});

	test("a signature round-trips", () => {
		const exp = NOW + 60;
		const sig = signStream(KEY, HASH, 1, exp);

		expect(sig).toMatch(/^[0-9a-f]{64}$/);
		expect(verifyStream(KEY, HASH, 1, exp, sig, NOW)).toBe("ok");
	});

	test("the playlist target round-trips", () => {
		const sig = signStream(KEY, HASH, "playlist", NOW);

		expect(verifyStream(KEY, HASH, "playlist", NOW, sig, NOW)).toBe("ok");
	});

	test("a valid signature past its expiry is expired", () => {
		const exp = NOW - 1;
		const sig = signStream(KEY, HASH, 1, exp);

		expect(verifyStream(KEY, HASH, 1, exp, sig, NOW)).toBe("expired");
	});

	test("a signature made for file 1 is bad for file 2", () => {
		const exp = NOW + 60;
		const sig = signStream(KEY, HASH, 1, exp);

		expect(verifyStream(KEY, HASH, 2, exp, sig, NOW)).toBe("bad");
		expect(verifyStream(KEY, HASH, "playlist", exp, sig, NOW)).toBe("bad");
	});

	test("a tampered hash is bad", () => {
		const exp = NOW + 60;
		const sig = signStream(KEY, HASH, 1, exp);

		expect(verifyStream(KEY, "cd".repeat(20), 1, exp, sig, NOW)).toBe("bad");
	});

	test("a pushed-out expiry is bad, not ok", () => {
		const sig = signStream(KEY, HASH, 1, NOW - 1);

		expect(verifyStream(KEY, HASH, 1, NOW + 3600, sig, NOW)).toBe("bad");
	});

	test("a malformed or foreign-key signature is bad", () => {
		const exp = NOW + 60;
		const other = deriveStreamKey("y".repeat(32));

		expect(verifyStream(KEY, HASH, 1, exp, "", NOW)).toBe("bad");
		expect(verifyStream(KEY, HASH, 1, exp, "zz", NOW)).toBe("bad");
		expect(
			verifyStream(KEY, HASH, 1, exp, signStream(other, HASH, 1, exp), NOW),
		).toBe("bad");
	});

	test("the hash's letter case does not matter", () => {
		const sig = signStream(KEY, HASH.toUpperCase(), 1, NOW);

		expect(verifyStream(KEY, HASH, 1, NOW, sig, NOW)).toBe("ok");
	});

	test("signedStreamUrl builds an absolute URL that verifies", () => {
		const { url, exp } = signedStreamUrl(
			KEY,
			"https://bt.example/",
			HASH,
			3,
			NOW,
		);
		const parsed = new URL(url);

		expect(exp).toBe(NOW + STREAM_LINK_TTL_SEC);
		expect(parsed.origin + parsed.pathname).toBe(
			`https://bt.example/api/stream/${HASH}/3`,
		);
		expect(parsed.searchParams.get("exp")).toBe(String(exp));
		const sig = parsed.searchParams.get("sig") ?? "";
		expect(verifyStream(KEY, HASH, 3, exp, sig, NOW)).toBe("ok");
	});

	test("signedStreamUrl points the playlist at playlist.m3u", () => {
		const { url } = signedStreamUrl(
			KEY,
			"https://bt.example",
			HASH,
			"playlist",
			NOW,
		);

		expect(new URL(url).pathname).toBe(`/api/stream/${HASH}/playlist.m3u`);
	});
});
