import {
	and,
	asc,
	desc,
	eq,
	inArray,
	isNotNull,
	like,
	ne,
	or,
	sql,
} from "drizzle-orm";

import { db } from "../../db/db";
import { titleWatches } from "../../db/title/title-watch.schema";
import { topicUrlVariants } from "../topic-tag";
import type { TitleWatchRecord, WatchState } from "./check-topic-now";

export type TitleWatchRow = typeof titleWatches.$inferInsert;

function toIso(value: Date | null | undefined): string | null {
	return value ? value.toISOString() : null;
}

function toDate(value: string | null): Date | null {
	return value ? new Date(value) : null;
}

export function fromWatchRow(row: TitleWatchRow): TitleWatchRecord {
	return {
		id: row.id,
		topicUrl: row.topicUrl ?? null,
		titleId: row.titleId ?? null,
		kind: row.kind ?? null,
		watch: row.watch,
		source: row.source,
		season: row.season ?? null,
		titleName: row.titleName ?? null,
		poster: row.poster ?? null,
		year: row.year ?? null,
		size: row.size ?? null,
		registeredAt: toIso(row.registeredAt),
		contentHash: row.contentHash ?? null,
		qbHash: row.qbHash ?? null,
		lastCheckedAt: toIso(row.lastCheckedAt),
		lastChangedAt: toIso(row.lastChangedAt),
		lastError: row.lastError ?? null,
		waitingOutcome: row.waitingOutcome ?? null,
		waitingOutcomeDetail: row.waitingOutcomeDetail ?? null,
		wanted: row.wanted ?? null,
		ignoredTopics: row.ignoredTopics ?? [],
		releaseTitle: row.releaseTitle ?? null,
		findings: row.findings ?? null,
		schedule: row.schedule ?? null,
		episodes: row.episodes ?? null,
		packDownloadedAt: toIso(row.packDownloadedAt),
		completedBy: row.completedBy ?? null,
		keepWatching: row.keepWatching ?? false,
		createdAt: (row.createdAt ?? new Date()).toISOString(),
	};
}

export function toWatchRow(record: TitleWatchRecord): TitleWatchRow {
	return {
		id: record.id,
		topicUrl: record.topicUrl,
		titleId: record.titleId,
		kind: record.kind,
		watch: record.watch,
		source: record.source,
		season: record.season,
		titleName: record.titleName,
		poster: record.poster,
		year: record.year,
		size: record.size,
		registeredAt: toDate(record.registeredAt),
		contentHash: record.contentHash,
		qbHash: record.qbHash,
		lastCheckedAt: toDate(record.lastCheckedAt),
		lastChangedAt: toDate(record.lastChangedAt),
		lastError: record.lastError,
		waitingOutcome: record.waitingOutcome,
		waitingOutcomeDetail: record.waitingOutcomeDetail,
		wanted: record.wanted,
		ignoredTopics: record.ignoredTopics,
		releaseTitle: record.releaseTitle,
		findings: record.findings,
		schedule: record.schedule,
		episodes: record.episodes,
		packDownloadedAt: toDate(record.packDownloadedAt),
		completedBy: record.completedBy,
		keepWatching: record.keepWatching,
		createdAt: new Date(record.createdAt),
		updatedAt: new Date(),
	};
}

export async function loadWatchById(
	id: string,
): Promise<TitleWatchRecord | null> {
	const rows = await db
		.select()
		.from(titleWatches)
		.where(eq(titleWatches.id, id))
		.limit(1);
	const row = rows[0];
	return row ? fromWatchRow(row) : null;
}

/**
 * The Topic's watch, whichever mirror its link came from. Where an older version
 * left a nameless copy next to the Title's own row, the Title's row wins.
 */
export function watchByTopicUrlQuery(topicUrl: string) {
	const { urls, prefix } = topicUrlVariants(topicUrl);
	return db
		.select()
		.from(titleWatches)
		.where(
			or(
				inArray(titleWatches.topicUrl, urls),
				prefix ? like(titleWatches.topicUrl, `${prefix}%`) : undefined,
			),
		)
		.orderBy(
			asc(sql`${titleWatches.titleId} is null`),
			desc(sql`${titleWatches.topicUrl} = ${topicUrl}`),
		)
		.limit(1);
}

export async function loadWatchByTopicUrl(
	topicUrl: string,
): Promise<TitleWatchRecord | null> {
	const rows = await watchByTopicUrlQuery(topicUrl);
	const row = rows[0];
	return row ? fromWatchRow(row) : null;
}

/**
 * The Title's watch: an active one (`watch <> 'off'`) first, then the newest;
 * rows migrated together share `created_at`, so the last updated one breaks the tie.
 */
export function titleWatchByTitleIdQuery(titleId: string) {
	return db
		.select()
		.from(titleWatches)
		.where(eq(titleWatches.titleId, titleId))
		.orderBy(
			asc(sql`${titleWatches.watch} = 'off'`),
			desc(titleWatches.createdAt),
			desc(titleWatches.updatedAt),
		)
		.limit(1);
}

export async function loadWatchByTitleId(
	titleId: string,
): Promise<TitleWatchRecord | null> {
	const rows = await titleWatchByTitleIdQuery(titleId);
	const row = rows[0];
	return row ? fromWatchRow(row) : null;
}

export async function saveWatch(record: TitleWatchRecord): Promise<void> {
	const { id: _id, createdAt: _createdAt, ...set } = toWatchRow(record);
	await db
		.insert(titleWatches)
		.values(toWatchRow(record))
		.onConflictDoUpdate({ target: titleWatches.id, set });
}

export async function deleteWatch(id: string): Promise<void> {
	await db.delete(titleWatches).where(eq(titleWatches.id, id));
}

export async function listWatchesByState(
	states: WatchState[],
): Promise<TitleWatchRecord[]> {
	if (states.length === 0) {
		return [];
	}
	const rows = await db
		.select()
		.from(titleWatches)
		.where(inArray(titleWatches.watch, states));
	return rows.map(fromWatchRow);
}

/** Whether some watch gave this Topic up on purpose (see `ignoredTopics`). */
export async function isIgnoredTopic(topicUrl: string): Promise<boolean> {
	const rows = await db
		.select({ id: titleWatches.id })
		.from(titleWatches)
		.where(
			or(
				...topicUrlVariants(topicUrl).urls.map(
					(url) =>
						sql`${titleWatches.ignoredTopics} @> ${JSON.stringify([url])}::jsonb`,
				),
			),
		)
		.limit(1);
	return rows.length > 0;
}

/** Watches shown on the watchlist: linked to a Title and not switched off, newest first. */
export async function listWatchlistRecords(): Promise<TitleWatchRecord[]> {
	const rows = await db
		.select()
		.from(titleWatches)
		.where(and(isNotNull(titleWatches.titleId), ne(titleWatches.watch, "off")))
		.orderBy(desc(titleWatches.createdAt));
	return rows.map(fromWatchRow);
}

/** Watches that already point at a Title (used to link live Transfers to Titles). */
export async function listTitledWatches(): Promise<
	Array<{ topicUrl: string | null; titleId: string; qbHash: string | null }>
> {
	const rows = await db
		.select({
			topicUrl: titleWatches.topicUrl,
			titleId: titleWatches.titleId,
			qbHash: titleWatches.qbHash,
		})
		.from(titleWatches)
		.where(isNotNull(titleWatches.titleId));
	return rows.flatMap((row) =>
		row.titleId
			? [{ topicUrl: row.topicUrl, titleId: row.titleId, qbHash: row.qbHash }]
			: [],
	);
}

/** Name and poster of every Title that was ever watched, the freshest copy of each. */
export async function listWatchedTitles(): Promise<
	Map<string, { name: string; poster: string | null }>
> {
	const rows = await db
		.select({
			titleId: titleWatches.titleId,
			name: titleWatches.titleName,
			poster: titleWatches.poster,
		})
		.from(titleWatches)
		.where(
			and(isNotNull(titleWatches.titleId), isNotNull(titleWatches.titleName)),
		)
		.orderBy(asc(titleWatches.updatedAt));
	return new Map(
		rows.flatMap(({ titleId, name, poster }) =>
			titleId && name ? [[titleId, { name, poster }] as const] : [],
		),
	);
}
