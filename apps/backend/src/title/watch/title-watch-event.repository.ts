import { desc, eq, inArray, or } from "drizzle-orm";

import { db } from "../../db/db";
import { titleWatchEvents } from "../../db/title/title-watch-event.schema";
import {
	FEED_EVENT_KINDS,
	type TitleWatchEvent,
	type TitleWatchEventKind,
	type WatchEventStore,
	type WatchHistoryEvent,
} from "./title-watch-event";

function fromRow(row: typeof titleWatchEvents.$inferSelect): WatchHistoryEvent {
	return {
		id: row.id,
		titleId: row.titleId,
		topicUrl: row.topicUrl,
		kind: row.kind,
		message: row.message,
		previousSize: row.previousSize,
		newSize: row.newSize,
		createdAt: row.createdAt.toISOString(),
	};
}

export async function appendWatchEvent(
	event: WatchHistoryEvent,
): Promise<void> {
	await db.insert(titleWatchEvents).values({
		id: event.id,
		titleId: event.titleId,
		topicUrl: event.topicUrl,
		kind: event.kind,
		message: event.message,
		previousSize: event.previousSize,
		newSize: event.newSize,
		createdAt: new Date(event.createdAt),
	});
}

function isFeedEvent(event: WatchHistoryEvent): event is TitleWatchEvent {
	return (FEED_EVENT_KINDS as readonly string[]).includes(event.kind);
}

/** Feed events only: the watch's own history kinds stay on the watchlist. */
export async function listRecentWatchEvents(
	limit: number,
): Promise<TitleWatchEvent[]> {
	const rows = await db
		.select()
		.from(titleWatchEvents)
		.where(
			inArray(titleWatchEvents.kind, [
				...FEED_EVENT_KINDS,
			] satisfies TitleWatchEventKind[]),
		)
		.orderBy(desc(titleWatchEvents.createdAt))
		.limit(limit);
	return rows.map(fromRow).filter(isFeedEvent);
}

/** One watch's history, newest first: its Title's events plus its Topic's. */
export async function listWatchHistory(input: {
	titleId: string | null;
	topicUrl: string | null;
	limit: number;
}): Promise<WatchHistoryEvent[]> {
	const owners = [
		input.titleId ? eq(titleWatchEvents.titleId, input.titleId) : null,
		input.topicUrl ? eq(titleWatchEvents.topicUrl, input.topicUrl) : null,
	].filter((condition) => condition !== null);
	if (owners.length === 0) return [];
	const rows = await db
		.select()
		.from(titleWatchEvents)
		.where(or(...owners))
		.orderBy(desc(titleWatchEvents.createdAt))
		.limit(input.limit);
	return rows.map(fromRow);
}

export const watchEventStore: WatchEventStore = {
	append: appendWatchEvent,
	listRecent: listRecentWatchEvents,
};
