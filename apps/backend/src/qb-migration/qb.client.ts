import { loadQbittorrentConfig } from "../settings/qbittorrent-config";
import type { QbittorrentTorrent, QbittorrentTorrentFile } from "./qb.types";

/**
 * Minimal qBittorrent HTTP client kept only for the R1 -> rqbit migration
 * (Task 11 reads the legacy client's torrents to carry tags/links over).
 * Do not add new features here; the engine (`engine/`) is the production client.
 */

export class QbittorrentNotConfiguredError extends Error {
	constructor() {
		super("qBittorrent is not configured. Set URL and API key in Settings.");
		this.name = "QbittorrentNotConfiguredError";
	}
}

async function qbittorrentRequest(
	path: string,
	init?: RequestInit,
): Promise<Response> {
	const config = await loadQbittorrentConfig();
	if (!config) {
		throw new QbittorrentNotConfiguredError();
	}

	const url = `${config.url}/api/v2${path}`;
	const response = await fetch(url, {
		...init,
		headers: {
			Authorization: `Bearer ${config.apiKey}`,
			...init?.headers,
		},
	});

	if (!response.ok) {
		const body = await response.text();
		throw new Error(
			`qBittorrent API ${path} failed (${response.status}): ${body || response.statusText}`,
		);
	}

	return response;
}

export async function getTorrents(): Promise<QbittorrentTorrent[]> {
	const response = await qbittorrentRequest("/torrents/info");
	return response.json() as Promise<QbittorrentTorrent[]>;
}

export async function getTorrentFiles(
	hash: string,
): Promise<QbittorrentTorrentFile[]> {
	const response = await qbittorrentRequest(
		`/torrents/files?hash=${encodeURIComponent(hash)}`,
	);
	return response.json() as Promise<QbittorrentTorrentFile[]>;
}

/** The raw `.torrent` file bytes, straight from qB (used to add it to the engine). */
export async function exportTorrent(hash: string): Promise<Uint8Array> {
	const response = await qbittorrentRequest(
		`/torrents/export?hash=${encodeURIComponent(hash)}`,
	);
	return new Uint8Array(await response.arrayBuffer());
}

function torrentHashesBody(
	hash: string,
	extra?: Record<string, string>,
): string {
	const params = new URLSearchParams({ hashes: hash, ...extra });
	return params.toString();
}

/** Stop a torrent (download or seeding). qBittorrent 5+ uses /stop (was /pause). */
export async function pauseTorrent(hash: string): Promise<void> {
	await qbittorrentRequest("/torrents/stop", {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: torrentHashesBody(hash),
	});
}

/** Remove torrent from qBittorrent, keeping downloaded files. */
export async function deleteTorrentKeepFiles(hash: string): Promise<void> {
	await qbittorrentRequest("/torrents/delete", {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: torrentHashesBody(hash, { deleteFiles: "false" }),
	});
}
