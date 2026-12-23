import {
	parseTorrentId,
	type TrackerSource,
} from "@brotracker/rutracker-ts/tracker/torrent-id";

import { errorMessage } from "./tracker-error";

/** Image hosts (e.g. fastpic) often 404 hotlinks without a forum Referer. */
const REFERER: Record<TrackerSource, string> = {
	rutracker: "https://rutracker.org/",
	kinozal: "https://kinozal.me/",
	rutor: "https://rutor.info/",
};

const USER_AGENT =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

export type CoverDownloadDeps = {
	fetchImage: (
		url: string,
		options: { headers: Record<string, string>; proxyUrl: string | null },
	) => Promise<Response>;
	/** Proxy set up for the tracker, if any. */
	loadProxyUrl: (source: TrackerSource) => Promise<string | null>;
	onWarn: (message: string, context: Record<string, unknown>) => void;
};

async function readImage(response: Response): Promise<Uint8Array> {
	if (!response.ok) {
		throw new Error(`HTTP ${response.status}`);
	}
	// A page instead of the picture. Other types are left to the decoder: fastpic
	// serves WebP as `application/octet-stream`.
	const contentType = response.headers.get("content-type") ?? "";
	if (contentType.startsWith("text/")) {
		throw new Error(`not an image: ${contentType}`);
	}
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (bytes.byteLength === 0) {
		throw new Error("empty image body");
	}
	return bytes;
}

/**
 * Downloads a cover, `null` when it can't. Goes through the tracker's proxy
 * first: Kinozal keeps covers on its own (blocked) site. Image hosts that turn
 * the proxy away get a direct try.
 */
export function createCoverDownload(deps: CoverDownloadDeps) {
	return async function downloadCover(
		torrentId: string,
		url: string,
	): Promise<Uint8Array | null> {
		const { source } = parseTorrentId(torrentId);
		const headers = { Referer: REFERER[source], "User-Agent": USER_AGENT };
		const proxyUrl = await deps.loadProxyUrl(source);

		for (const via of proxyUrl ? [proxyUrl, null] : [null]) {
			try {
				return await readImage(
					await deps.fetchImage(url, { headers, proxyUrl: via }),
				);
			} catch (error) {
				deps.onWarn("cover fetch: download failed", {
					torrentId,
					url,
					viaProxy: via !== null,
					err: errorMessage(error),
				});
			}
		}
		return null;
	};
}
