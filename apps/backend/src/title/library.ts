import { parseReleaseSeasons } from "@brotracker/rutracker-ts/tracker/release-title";

import type { TopicLiveTorrent } from "./title.types";
import { createTransferTitleResolver } from "./transfer-title";
import {
	type EpisodeProgress,
	parseEpisodeProgress,
} from "./watch/episode-progress";
import type { EngineTorrentSummary } from "./watch/sync-watches-from-engine";

const DONE_PROGRESS = 0.999;

export type LibraryStatus = "downloaded" | "downloading";

export type LibrarySeason = {
	status: LibraryStatus;
	/** Episodes in the release; null for a multi-season pack or an unclear name. */
	episodes: EpisodeProgress | null;
};

export type LibraryEntry = {
	status: LibraryStatus;
	/** Season number → what is held; empty for films and unclear releases. */
	seasons: Record<number, LibrarySeason>;
};

/** A torrent the engine holds, as remembered in the database. */
export type HeldTorrent = {
	hash: string;
	topicId: string | null;
	isCompleted: boolean;
	/** Name of the cached tracker release; null when it was never cached. */
	releaseTitle: string | null;
};

export type TitleLibraryDeps = {
	listHeldTorrents: () => Promise<HeldTorrent[]>;
	loadAllLinks: () => Promise<Record<string, string>>;
	listTitledWatches: () => Promise<
		Array<{ topicUrl: string | null; titleId: string; qbHash: string | null }>
	>;
	/** Live engine views; `[]` while the engine is down. */
	listTopicTorrents: () => Promise<TopicLiveTorrent[]>;
	listEngineTorrents: () => Promise<EngineTorrentSummary[]>;
};

/** The better of two holdings of one season: finished first, then more episodes. */
function betterSeason(a: LibrarySeason, b: LibrarySeason): LibrarySeason {
	if (a.status !== b.status) {
		return a.status === "downloaded" ? a : b;
	}
	return (b.episodes?.have ?? 0) > (a.episodes?.have ?? 0) ? b : a;
}

/**
 * Which Titles are already in the downloads. Built from the stored engine
 * rows, so marks stay on the pages while the engine is restarting; live data
 * only refines them.
 */
export function createTitleLibrary(deps: TitleLibraryDeps) {
	return {
		async list(): Promise<{ titles: Record<string, LibraryEntry> }> {
			const [held, links, watches, live, summaries] = await Promise.all([
				deps.listHeldTorrents(),
				deps.loadAllLinks(),
				deps.listTitledWatches(),
				deps.listTopicTorrents(),
				deps.listEngineTorrents(),
			]);
			const titleIdFor = createTransferTitleResolver(links, watches);
			const progressByHash = new Map(live.map((t) => [t.hash, t.progress]));
			const nameByHash = new Map(summaries.map((t) => [t.hash, t.name]));

			const titles: Record<string, LibraryEntry> = {};
			for (const torrent of held) {
				const titleId = titleIdFor(torrent.hash, torrent.topicId);
				if (!titleId) {
					continue;
				}
				const isDone =
					torrent.isCompleted ||
					(progressByHash.get(torrent.hash) ?? 0) >= DONE_PROGRESS;
				const status: LibraryStatus = isDone ? "downloaded" : "downloading";

				titles[titleId] ??= { status, seasons: {} };
				const entry = titles[titleId];
				if (isDone) {
					entry.status = "downloaded";
				}

				const name = torrent.releaseTitle ?? nameByHash.get(torrent.hash);
				if (!name || !titleId.startsWith("tmdb:tv:")) {
					continue;
				}
				const seasons = parseReleaseSeasons(name);
				const episodes =
					seasons.length === 1 ? parseEpisodeProgress(name) : null;
				for (const number of seasons) {
					const season = { status, episodes };
					const known = entry.seasons[number];
					entry.seasons[number] = known ? betterSeason(known, season) : season;
				}
			}
			return { titles };
		},
	};
}
