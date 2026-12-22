import { createHmac, timingSafeEqual } from "node:crypto";

/** A v1 (SHA-1, 40 hex chars) info hash: the only torrent id ever put into an rqbit URL. */
export const INFO_HASH_V1 = /^[0-9a-fA-F]{40}$/;

/** How long a signed stream or playlist link stays valid: 12 hours. */
export const STREAM_LINK_TTL_SEC = 43_200;

/** A file by rqbit's own index, or the torrent's playlist. */
export type StreamTarget = number | "playlist";

export type StreamSignature = { exp: number; sig: string };

/** The signing key: `HMAC-SHA256(betterAuthSecret, "brotracker-stream-v1")`. */
export function deriveStreamKey(betterAuthSecret: string): Uint8Array {
	return createHmac("sha256", betterAuthSecret)
		.update("brotracker-stream-v1")
		.digest();
}

/** Hex `HMAC-SHA256(key, "<infoHash>:<fileIdx|playlist>:<exp>")`; the hash is lower-cased first. */
export function signStream(
	key: Uint8Array,
	hash: string,
	target: StreamTarget,
	exp: number,
): string {
	return createHmac("sha256", key)
		.update(`${hash.toLowerCase()}:${target}:${exp}`)
		.digest("hex");
}

/** The signature is checked (in constant time) before the expiry, so a forged link is "bad", never "expired". */
export function verifyStream(
	key: Uint8Array,
	hash: string,
	target: StreamTarget,
	exp: number,
	sig: string,
	nowSec: number,
): "ok" | "expired" | "bad" {
	if (!/^[0-9a-f]{64}$/i.test(sig)) {
		return "bad";
	}
	const expected = Buffer.from(signStream(key, hash, target, exp), "hex");
	if (!timingSafeEqual(expected, Buffer.from(sig, "hex"))) {
		return "bad";
	}
	return exp < nowSec ? "expired" : "ok";
}

/** Absolute `/api/stream/<hash>/<fileIdx|playlist.m3u>?exp=…&sig=…` under `baseUrl`. */
export function streamUrl(
	baseUrl: string,
	hash: string,
	target: StreamTarget,
	{ exp, sig }: StreamSignature,
): string {
	const leaf = target === "playlist" ? "playlist.m3u" : String(target);
	return `${baseUrl.replace(/\/+$/, "")}/api/stream/${hash}/${leaf}?exp=${exp}&sig=${sig}`;
}

/** A fresh link valid for {@link STREAM_LINK_TTL_SEC} from `nowSec`. */
export function signedStreamUrl(
	key: Uint8Array,
	baseUrl: string,
	hash: string,
	target: StreamTarget,
	nowSec: number,
): { url: string; exp: number } {
	const exp = nowSec + STREAM_LINK_TTL_SEC;
	const sig = signStream(key, hash, target, exp);
	return { url: streamUrl(baseUrl, hash, target, { exp, sig }), exp };
}
