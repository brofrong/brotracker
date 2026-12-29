import type { TorrentFiles } from "../engine/engine.types";
import type { TitleKind } from "../title/title.types";
import type { PlexItem, PlexPlayback, PlexView } from "./plex.types";

const DAY_MS = 24 * 60 * 60 * 1000;
/** A profile that has not gone on with a film or a season for this long has dropped it. */
export const UNFINISHED_HOLD_DAYS = 30;
/** Plex records a finished view before the credits end, so it may be seen playing a bit later. */
const SAME_VIEWING_MS = DAY_MS / 2;
/** Creditless openings and other extras Plex ignores; more than this is an unmatched episode. */
const MAX_UNKNOWN_SHARE = 0.1;
const OWNER_ACCOUNT_ID = 1;

/** A torrent everything in which has been watched. */
export type CleanupItem = {
	hash: string;
	name: string;
	kind: TitleKind;
	title: string;
	year: number | null;
	seasons: number[];
	bytes: number;
	lastActivityAt: number;
	/** From this moment on it may go. */
	availableAt: number;
	/** Some profile has started it and may still go on. */
	isUnfinished: boolean;
	isKept: boolean;
};

export type CleanupPlanInput = {
	/** The downloads folder; the same folder has another path in Plex. */
	root: string;
	torrents: TorrentFiles[];
	/** Torrents of series that still get new episodes. */
	trackedHashes: ReadonlySet<string>;
	items: PlexItem[];
	views: PlexView[];
	playback: PlexPlayback[];
	afterDays: number;
};

type ProfileActivity = {
	watched: Set<string>;
	started: Set<string>;
	lastAt: number;
};

/** Finds Plex items by brotracker's paths: the end of the path is the same on both sides. */
function createItemLookup(
	root: string,
	paths: string[],
	items: PlexItem[],
): (path: string) => PlexItem | undefined {
	const byFile = new Map<string, PlexItem>();
	const byName = new Map<string, string[]>();
	for (const item of items) {
		for (const file of item.files) {
			byFile.set(file, item);
			const name = file.slice(file.lastIndexOf("/") + 1);
			byName.set(name, [...(byName.get(name) ?? []), file]);
		}
	}
	const prefix = root.replace(/\/+$/, "");
	const relative = (path: string) => path.slice(prefix.length);

	const votes = new Map<string, number>();
	for (const path of paths) {
		const tail = relative(path);
		for (const file of byName.get(path.slice(path.lastIndexOf("/") + 1)) ??
			[]) {
			if (!file.endsWith(tail)) continue;
			const plexRoot = file.slice(0, file.length - tail.length);
			votes.set(plexRoot, (votes.get(plexRoot) ?? 0) + 1);
		}
	}
	const [plexRoot] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? [];
	return (path) =>
		plexRoot === undefined
			? undefined
			: byFile.get(`${plexRoot}${relative(path)}`);
}

/** What each profile has done with these items since they are in the library. */
function activityByProfile(
	items: PlexItem[],
	viewsByKey: Map<string, PlexView[]>,
	playbackByKey: Map<string, PlexPlayback[]>,
): Map<number, ProfileActivity> {
	const profiles = new Map<number, ProfileActivity>();
	function profile(accountId: number, at: number): ProfileActivity {
		const known = profiles.get(accountId) ?? {
			watched: new Set(),
			started: new Set(),
			lastAt: at,
		};
		known.lastAt = Math.max(known.lastAt, at);
		profiles.set(accountId, known);
		return known;
	}

	for (const item of items) {
		const { ratingKey, addedAt } = item;
		for (const view of viewsByKey.get(ratingKey) ?? []) {
			// Plex keeps the views of a film that was deleted and is downloaded again now.
			if (view.viewedAt < addedAt) continue;
			profile(view.accountId, view.viewedAt).watched.add(ratingKey);
		}
		if (item.lastViewedAt !== null && item.lastViewedAt >= addedAt) {
			const owner = profile(OWNER_ACCOUNT_ID, item.lastViewedAt);
			if (item.isWatched) owner.watched.add(ratingKey);
			if (item.isStarted) owner.started.add(ratingKey);
		}
		for (const { accountId, lastSeenAt } of playbackByKey.get(ratingKey) ??
			[]) {
			if (lastSeenAt < addedAt) continue;
			const seen = profile(accountId, lastSeenAt);
			const isFinished = (viewsByKey.get(ratingKey) ?? []).some(
				(view) =>
					view.accountId === accountId &&
					view.viewedAt >= lastSeenAt - SAME_VIEWING_MS,
			);
			if (!isFinished) seen.started.add(ratingKey);
		}
	}
	return profiles;
}

function groupByKey<T extends { ratingKey: string | null }>(
	entries: T[],
): Map<string, T[]> {
	const groups = new Map<string, T[]>();
	for (const entry of entries) {
		if (entry.ratingKey === null) continue;
		const group = groups.get(entry.ratingKey);
		if (group) group.push(entry);
		else groups.set(entry.ratingKey, [entry]);
	}
	return groups;
}

/**
 * Torrents whose every video has been watched by somebody, the longest untouched first, and
 * when each may go. Anything unclear (not known to Plex, still downloading) is left out.
 */
export function planCleanup(input: CleanupPlanInput): CleanupItem[] {
	const viewsByKey = groupByKey(input.views);
	const playbackByKey = groupByKey(input.playback);
	const videosOf = (torrent: TorrentFiles) =>
		torrent.files.filter(
			(file) => file.included && file.playable && !file.isSample,
		);
	const findItem = createItemLookup(
		input.root,
		input.torrents.flatMap((torrent) =>
			videosOf(torrent).map(({ path }) => path),
		),
		input.items,
	);

	const plan: CleanupItem[] = [];
	for (const torrent of input.torrents) {
		if (!torrent.isCompleted || input.trackedHashes.has(torrent.id)) continue;

		const videos = videosOf(torrent);
		const items = new Map<string, PlexItem>();
		let videoBytes = 0;
		let unknownBytes = 0;
		for (const video of videos) {
			videoBytes += video.length;
			const item = findItem(video.path);
			if (item) items.set(item.ratingKey, item);
			else unknownBytes += video.length;
		}
		const [first] = items.values();
		if (!first || unknownBytes > videoBytes * MAX_UNKNOWN_SHARE) continue;

		const profiles = [
			...activityByProfile(
				[...items.values()],
				viewsByKey,
				playbackByKey,
			).values(),
		];
		const isWatched = [...items.keys()].every((key) =>
			profiles.some(({ watched }) => watched.has(key)),
		);
		if (!isWatched) continue;

		const lastActivityAt = Math.max(...profiles.map(({ lastAt }) => lastAt));
		const rested = lastActivityAt + input.afterDays * DAY_MS;
		const dropped = Math.max(
			0,
			...profiles
				.filter(
					({ watched, started }) =>
						started.size > 0 || watched.size < items.size,
				)
				.map(({ lastAt }) => lastAt + UNFINISHED_HOLD_DAYS * DAY_MS),
		);
		plan.push({
			hash: torrent.id,
			name: torrent.name,
			kind: first.kind,
			title: first.title,
			year: first.year,
			seasons: [
				...new Set([...items.values()].flatMap(({ season }) => season ?? [])),
			].sort((a, b) => a - b),
			bytes: torrent.files.reduce(
				(sum, file) => (file.included ? sum + file.length : sum),
				0,
			),
			lastActivityAt,
			availableAt: Math.max(rested, dropped),
			isUnfinished: dropped > rested,
			isKept: torrent.isKept,
		});
	}
	return plan.sort((a, b) => a.lastActivityAt - b.lastActivityAt);
}
