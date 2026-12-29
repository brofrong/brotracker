import type { TitleSchedule } from "../db/title/title-watch.schema";
import type { PlexItem, PlexTitle, PlexView } from "./plex.types";

export type NextSeasonDeps = {
	listViews: () => Promise<PlexView[]>;
	listItems: () => Promise<PlexItem[]>;
	listTitles: () => Promise<PlexTitle[]>;
	fetchSchedule: (titleId: string) => Promise<TitleSchedule>;
	/** The next season TMDB lists, `null` when there is none yet. */
	seasonAfter: (schedule: TitleSchedule, season: number) => number | null;
	filterHandled: (keys: string[]) => Promise<Set<string>>;
	markHandled: (keys: string[]) => Promise<void>;
	/** `false` when the season is in the downloads or the Title is being waited for already. */
	waitSeason: (titleId: string, season: number) => Promise<boolean>;
	onError: (titleId: string, error: unknown) => void;
};

type WatchedSeason = {
	showKey: string;
	season: number;
	episodes: Set<number>;
	lastViewedAt: number;
};

/** Episodes each profile has watched, per season. Specials have no next season. */
function watchedSeasons(views: PlexView[]): WatchedSeason[] {
	const seasons = new Map<string, WatchedSeason>();
	for (const { accountId, showKey, season, episode, viewedAt } of views) {
		if (showKey === null || !season || episode === null) continue;
		const key = `${accountId}:${showKey}:${season}`;
		const known = seasons.get(key) ?? {
			showKey,
			season,
			episodes: new Set<number>(),
			lastViewedAt: viewedAt,
		};
		known.episodes.add(episode);
		known.lastViewedAt = Math.max(known.lastViewedAt, viewedAt);
		seasons.set(key, known);
	}
	return [...seasons.values()];
}

/**
 * Once a profile has watched a whole season, the next one goes to «Жду». A season that is not
 * announced yet is asked for again later: `since` only limits when the last one was finished.
 */
export function createNextSeason(deps: NextSeasonDeps) {
	return {
		async run(since: number): Promise<{ added: number }> {
			const recent = watchedSeasons(await deps.listViews()).filter(
				({ lastViewedAt }) => lastViewedAt >= since,
			);
			if (recent.length === 0) return { added: 0 };

			const titles = new Map(
				(await deps.listTitles()).map(({ ratingKey, titleId }) => [
					ratingKey,
					titleId,
				]),
			);
			let added = 0;
			const checked = new Set<string>();
			for (const { showKey, season, episodes } of recent) {
				const titleId = titles.get(showKey);
				if (!titleId?.startsWith("tmdb:tv:")) continue;
				try {
					const schedule = await deps.fetchSchedule(titleId);
					const total =
						schedule.seasons.find(({ number }) => number === season)
							?.episodes ?? 0;
					const next = deps.seasonAfter(schedule, season);
					if (total === 0 || episodes.size < total || next === null) continue;

					const key = `season:${titleId}:${next}`;
					if (checked.has(key)) continue;
					checked.add(key);
					if ((await deps.filterHandled([key])).has(key)) continue;
					const isInPlex = (await deps.listItems()).some(
						(item) => item.showKey === showKey && item.season === next,
					);
					if (!isInPlex && (await deps.waitSeason(titleId, next))) added += 1;
					await deps.markHandled([key]);
				} catch (error) {
					deps.onError(titleId, error);
				}
			}
			return { added };
		},
	};
}
