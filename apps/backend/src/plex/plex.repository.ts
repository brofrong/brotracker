import { inArray } from "drizzle-orm";

import { db } from "../db/db";
import { plexHandled } from "../db/plex/plex-handled.schema";
import { plexPlayback } from "../db/plex/plex-playback.schema";
import type { PlexPlayback } from "./plex.types";

export async function listPlayback(): Promise<PlexPlayback[]> {
	const rows = await db.select().from(plexPlayback);
	return rows.map((row) => ({ ...row, lastSeenAt: row.lastSeenAt.getTime() }));
}

export async function savePlayback(
	playing: Omit<PlexPlayback, "lastSeenAt">[],
	at: Date,
): Promise<void> {
	for (const { accountId, ratingKey } of playing) {
		await db
			.insert(plexPlayback)
			.values({ accountId, ratingKey, lastSeenAt: at })
			.onConflictDoUpdate({
				target: [plexPlayback.accountId, plexPlayback.ratingKey],
				set: { lastSeenAt: at },
			});
	}
}

/** Which of `keys` have been dealt with already. */
export async function filterHandled(keys: string[]): Promise<Set<string>> {
	if (keys.length === 0) return new Set();
	const rows = await db
		.select({ key: plexHandled.key })
		.from(plexHandled)
		.where(inArray(plexHandled.key, keys));
	return new Set(rows.map(({ key }) => key));
}

export async function markHandled(keys: string[]): Promise<void> {
	if (keys.length === 0) return;
	await db
		.insert(plexHandled)
		.values(keys.map((key) => ({ key })))
		.onConflictDoNothing();
}
