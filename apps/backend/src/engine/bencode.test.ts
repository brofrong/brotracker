import { describe, expect, test } from "bun:test";

import { trackersFromTorrent } from "./bencode";

const encode = (text: string) => new TextEncoder().encode(text);
const str = (s: string) => `${encode(s).length}:${s}`;

describe("trackersFromTorrent", () => {
	test("returns announce plus announce-list, flattened and deduped", () => {
		const torrent = encode(
			`d${str("announce")}${str("http://a/ann")}` +
				`${str("announce-list")}ll${str("http://a/ann")}el${str("udp://b:80")}ee` +
				`${str("info")}d${str("length")}i5e${str("name")}${str("x")}ee`,
		);

		expect(trackersFromTorrent(torrent)).toEqual([
			"http://a/ann",
			"udp://b:80",
		]);
	});

	test("returns [] on bytes it cannot decode", () => {
		expect(trackersFromTorrent(encode("not a torrent"))).toEqual([]);
		expect(trackersFromTorrent(encode("d8:announce99:short"))).toEqual([]);
		expect(trackersFromTorrent(new Uint8Array())).toEqual([]);
	});
});
