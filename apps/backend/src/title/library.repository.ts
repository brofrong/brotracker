import { eq, or, sql } from "drizzle-orm";

import { db } from "../db/db";
import { engineTorrent } from "../db/engine/engine-torrent.schema";
import { torrents } from "../db/torrent/torrent.schema";
import type { HeldTorrent } from "./library";
import type { TitleRelease } from "./title.types";
import { extractTopicId } from "./topic-tag";

/** Engine rows with the cached release they came from. Bare digits are legacy RuTracker ids. */
export async function listHeldTorrents(): Promise<HeldTorrent[]> {
	const rows = await db
		.select({
			hash: engineTorrent.infoHash,
			topicId: engineTorrent.topicId,
			completedAt: engineTorrent.completedAt,
			releaseTitle: torrents.title,
		})
		.from(engineTorrent)
		.leftJoin(
			torrents,
			or(
				eq(torrents.torrentId, engineTorrent.topicId),
				eq(torrents.torrentId, sql`'rutracker:' || ${engineTorrent.topicId}`),
			),
		);
	return rows.map(({ completedAt, ...row }) => ({
		...row,
		isCompleted: completedAt !== null,
	}));
}

/** The cached release of a Topic, or of the torrent added from it. */
export async function loadRelease(
	ref: { topicUrl: string } | { hash: string },
): Promise<TitleRelease | null> {
	if ("hash" in ref) {
		const [row] = await db
			.select({ title: torrents.title, topicUrl: torrents.topicUrl })
			.from(engineTorrent)
			.innerJoin(torrents, eq(torrents.torrentId, engineTorrent.topicId))
			.where(eq(engineTorrent.infoHash, ref.hash.toLowerCase()))
			.limit(1);
		return row ?? null;
	}

	const topicId = extractTopicId(ref.topicUrl);
	if (!topicId) {
		return null;
	}
	const [row] = await db
		.select({ title: torrents.title, topicUrl: torrents.topicUrl })
		.from(torrents)
		.where(eq(torrents.torrentId, topicId))
		.limit(1);
	return row ?? null;
}
