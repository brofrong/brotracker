import type { WatchlistEntry } from "./plex.types";

const keyOf = (entry: WatchlistEntry) => `watchlist:${entry.guid}`;

export type WatchlistImportDeps = {
	listWatchlist: () => Promise<WatchlistEntry[]>;
	resolveTitleId: (entry: WatchlistEntry) => Promise<string | null>;
	filterHandled: (keys: string[]) => Promise<Set<string>>;
	markHandled: (keys: string[]) => Promise<void>;
	/** Titles there is no need to wait for: in Plex or in the downloads already. */
	listOwnedTitles: () => Promise<Set<string>>;
	/** Puts the Title on «Жду» and looks for a release at once. */
	wait: (titleId: string) => Promise<void>;
	onError: (entry: WatchlistEntry, error: unknown) => void;
};

/** Copies titles newly added to the Plex watchlist to «Жду», each of them once. */
export function createWatchlistImport(deps: WatchlistImportDeps) {
	return {
		/** Notes down what is in the list now, so that only later additions are waited for. */
		async seed(): Promise<void> {
			await deps.markHandled((await deps.listWatchlist()).map(keyOf));
		},

		async run(): Promise<{ added: number }> {
			const entries = await deps.listWatchlist();
			const handled = await deps.filterHandled(entries.map(keyOf));
			const fresh = entries.filter((entry) => !handled.has(keyOf(entry)));
			if (fresh.length === 0) return { added: 0 };

			const owned = await deps.listOwnedTitles();
			let added = 0;
			for (const entry of fresh) {
				try {
					const titleId = await deps.resolveTitleId(entry);
					if (titleId && !owned.has(titleId)) {
						await deps.wait(titleId);
						added += 1;
					}
					await deps.markHandled([keyOf(entry)]);
				} catch (error) {
					// Not noted down, so the next run tries again.
					deps.onError(entry, error);
				}
			}
			return { added };
		},
	};
}
