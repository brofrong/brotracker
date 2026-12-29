import type { TitleKind } from "../title/title.types";

/** Plex did not do what was asked; `status` is its HTTP answer, `null` when there was none. */
export class PlexError extends Error {
	status: number | null;

	constructor(message: string, status: number | null = null) {
		super(message);
		this.name = "PlexError";
		this.status = status;
	}
}

/** A film or an episode in the Plex library. */
export type PlexItem = {
	ratingKey: string;
	kind: TitleKind;
	/** Name of the film, or of the series. */
	title: string;
	year: number | null;
	/** Episodes only. */
	showKey: string | null;
	season: number | null;
	/** Paths as the Plex server sees them. */
	files: string[];
	/** By the profile the token belongs to; includes "mark as watched". */
	isWatched: boolean;
	/** That profile stopped in the middle. */
	isStarted: boolean;
	lastViewedAt: number | null;
	/** When it appeared in the library; an item deleted and added again starts anew. */
	addedAt: number;
};

/** A film or a series Plex has matched to TMDB. */
export type PlexTitle = { ratingKey: string; titleId: string };

/** One finished view, by any profile. */
export type PlexView = {
	accountId: number;
	/** Null once the item is gone from Plex. */
	ratingKey: string | null;
	/** Episodes only. */
	showKey: string | null;
	season: number | null;
	episode: number | null;
	viewedAt: number;
};

export type PlexPlayback = {
	accountId: number;
	ratingKey: string;
	lastSeenAt: number;
};

export type PlexServer = {
	/** The server's id, used in links to it. */
	identity: () => Promise<string>;
	listItems: () => Promise<PlexItem[]>;
	listTitles: () => Promise<PlexTitle[]>;
	listViews: () => Promise<PlexView[]>;
	/** What is being played right now. */
	listPlaying: () => Promise<Omit<PlexPlayback, "lastSeenAt">[]>;
};

export type WatchlistEntry = { guid: string; ratingKey: string };

/** plex.tv: the account rather than the media server. */
export type PlexAccount = {
	createPin: () => Promise<{ id: number; url: string }>;
	/** Null until the person has confirmed the sign-in. */
	readPin: (id: number) => Promise<string | null>;
	/** Addresses of the account's own media servers. */
	listServerUrls: (token: string) => Promise<string[]>;
	listWatchlist: (token: string) => Promise<WatchlistEntry[]>;
	/** Null when Plex does not know the TMDB id. */
	resolveTitleId: (
		token: string,
		entry: WatchlistEntry,
	) => Promise<string | null>;
};
