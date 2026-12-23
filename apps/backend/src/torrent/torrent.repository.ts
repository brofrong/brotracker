import type { SearchResult } from "@brotracker/rutracker-ts/tracker/tracker-interface";
import { inArray, sql } from "drizzle-orm";

import { db } from "../db/db";
import { torrents } from "../db/torrent/torrent.schema";
import { compareTorrentQuality } from "./quality-score";
import { normalizeTitle } from "./title-norm";
import type { LocalCatalogHit } from "./torrent.types";

export const TITLE_SIMILARITY_THRESHOLD = 0.3;

type TorrentRow = {
	torrent_id: string;
	title: string;
	title_norm: string;
	category: string;
	forum_id: string;
	author_id: string;
	size: number | string | bigint;
	seeds: number;
	leeches: number;
	downloads: number;
	registered_at: Date | string;
	torrent_file_url: string;
	topic_url: string;
	hdr: "HDR" | "SDR" | null;
	resolution: "4K" | "1080p" | "720p" | "SD" | null;
	image_key: string | null;
	last_seen_at: Date | string;
	score?: number;
};

function mapRow(row: TorrentRow): LocalCatalogHit {
	return {
		torrentId: row.torrent_id,
		title: row.title,
		category: row.category,
		forumId: row.forum_id,
		authorId: row.author_id,
		size: Number(row.size),
		seeds: row.seeds,
		leeches: row.leeches,
		downloads: row.downloads,
		date:
			row.registered_at instanceof Date
				? row.registered_at
				: new Date(row.registered_at),
		torrentFileUrl: row.torrent_file_url,
		topicUrl: row.topic_url,
		hdr: row.hdr,
		resolution: row.resolution,
		imageKey: row.image_key,
	};
}

export async function searchLocal(
	queryNorm: string,
): Promise<LocalCatalogHit[]> {
	// Filter by TITLE_SIMILARITY_THRESHOLD only — `<%` uses a stricter default (~0.6)
	// and would ignore our constant for typo-tolerant local hits.
	const rows = await db.execute<TorrentRow>(sql`
		SELECT *, word_similarity(${queryNorm}, title_norm) AS score
		FROM torrents
		WHERE word_similarity(${queryNorm}, title_norm) >= ${TITLE_SIMILARITY_THRESHOLD}
		ORDER BY score DESC
		LIMIT 100
	`);

	return rows
		.map((row) => ({
			result: mapRow(row),
			similarity: Number(row.score ?? 0),
		}))
		.sort((a, b) =>
			compareTorrentQuality(
				{
					seeds: a.result.seeds,
					size: a.result.size,
					hdr: a.result.hdr,
					resolution: a.result.resolution,
					similarity: a.similarity,
				},
				{
					seeds: b.result.seeds,
					size: b.result.size,
					hdr: b.result.hdr,
					resolution: b.result.resolution,
					similarity: b.similarity,
				},
			),
		)
		.map((item) => item.result);
}

/** So one search with hundreds of hits doesn't fill the whole list. */
const RECENT_PER_SEARCH = 4;

/**
 * The best-seeded hits of the latest tracker searches. Rows one tracker
 * returned for one search were stored together and share `last_seen_at`.
 */
export async function listRecent(limit: number): Promise<LocalCatalogHit[]> {
	const rows = await db.execute<TorrentRow>(sql`
		SELECT * FROM (
			SELECT *, row_number() OVER (
				PARTITION BY last_seen_at ORDER BY seeds DESC, torrent_id
			) AS place
			FROM torrents
		) AS ranked
		WHERE place <= ${RECENT_PER_SEARCH}
		ORDER BY last_seen_at DESC, place
		LIMIT ${limit}
	`);
	return rows.map(mapRow);
}

/** Cover object keys: `null` = no cover, absent = torrent isn't cached. */
export async function loadImageKeys(
	torrentIds: string[],
): Promise<Map<string, string | null>> {
	if (torrentIds.length === 0) {
		return new Map();
	}
	const rows = await db
		.select({ torrentId: torrents.torrentId, imageKey: torrents.imageKey })
		.from(torrents)
		.where(inArray(torrents.torrentId, torrentIds));
	return new Map(rows.map((row) => [row.torrentId, row.imageKey]));
}

export async function upsertFromTracker(
	results: SearchResult[],
): Promise<void> {
	if (results.length === 0) {
		return;
	}

	const now = new Date();
	const values = results.map((r) => ({
		torrentId: r.torrentId,
		title: r.title,
		titleNorm: normalizeTitle(r.title),
		category: r.category,
		forumId: r.forumId,
		authorId: r.authorId,
		size: r.size,
		seeds: r.seeds,
		leeches: r.leeches,
		downloads: r.downloads,
		registeredAt: r.date,
		torrentFileUrl: r.torrentFileUrl,
		topicUrl: r.topicUrl,
		hdr: r.hdr,
		resolution: r.resolution,
		lastSeenAt: now,
	}));

	await db
		.insert(torrents)
		.values(values)
		.onConflictDoUpdate({
			target: torrents.torrentId,
			set: {
				title: sql`excluded.title`,
				titleNorm: sql`excluded.title_norm`,
				category: sql`excluded.category`,
				forumId: sql`excluded.forum_id`,
				authorId: sql`excluded.author_id`,
				size: sql`excluded.size`,
				seeds: sql`excluded.seeds`,
				leeches: sql`excluded.leeches`,
				downloads: sql`excluded.downloads`,
				registeredAt: sql`excluded.registered_at`,
				torrentFileUrl: sql`excluded.torrent_file_url`,
				topicUrl: sql`excluded.topic_url`,
				hdr: sql`excluded.hdr`,
				resolution: sql`excluded.resolution`,
				lastSeenAt: sql`excluded.last_seen_at`,
				// intentionally omit image_key — preserve existing cover
			},
		});
}
