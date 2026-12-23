import {
	bigint,
	boolean,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	unique,
} from "drizzle-orm/pg-core";

export type TitleWatchState =
	"waiting" | "downloading" | "tracking" | "paused" | "completed" | "off";
export type TitleWatchSource = "auto-qb" | "manual";
export type TitleWatchKind = "films" | "tv";
export type TitleWatchWaitingOutcome =
	| "no-releases"
	| "only-camrip"
	| "below-resolution"
	| "no-hdr"
	| "no-voice"
	| "wrong-tracker"
	| "already-have"
	| "above-resolution"
	| "not-sdr"
	| "wrong-size"
	| "missing-words"
	| "stop-words"
	| "search-failed";

export type TitleWatchResolution = "720p" | "1080p" | "4K";

/**
 * The release a person waits for. `null` in a field (or an empty list) means
 * "as in the general rules from Settings".
 */
export type WantedRelease = {
	minResolution: TitleWatchResolution | null;
	maxResolution: TitleWatchResolution | null;
	hdr: "any" | "hdr" | "sdr" | null;
	voice: "any" | "russian" | null;
	minSizeGb: number | null;
	maxSizeGb: number | null;
	/** Every one of these must be in the release title. */
	includeWords: string[];
	/** None of these may be in the release title. */
	excludeWords: string[];
	/** Empty = any tracker. */
	trackers: Array<"rutracker" | "kinozal" | "rutor">;
};

/** A release of the right Title that the last search turned down, and every rule it broke. */
export type RejectedRelease = {
	title: string;
	topicUrl: string;
	torrentId: string;
	size: number;
	seeds: number;
	resolution: "4K" | "1080p" | "720p" | "SD" | null;
	isHdr: boolean;
	reasons: Array<
		Exclude<TitleWatchWaitingOutcome, "no-releases" | "search-failed">
	>;
};

/** What the last waiting search saw. */
export type WaitingFindings = {
	checkedAt: string;
	/** Releases that belong to the Title. */
	matched: number;
	/** Hits that turned out to be something else (other film, year or season). */
	unrelated: number;
	/** Closest to the rules first, a few only. */
	rejected: RejectedRelease[];
};

/** TMDB release calendar of a Title, kept so the list needs no network. */
export type TitleSchedule = {
	fetchedAt: string;
	/** TMDB status: "Released", "Returning Series", "Ended", ... */
	status: string | null;
	/** films: primary release date. */
	releaseDate: string | null;
	/** films: earliest digital or physical release. */
	digitalDate: string | null;
	/** tv */
	nextEpisode: {
		season: number;
		episode: number;
		airDate: string;
		name: string | null;
	} | null;
	/** tv */
	lastEpisode: { season: number; episode: number; airDate: string } | null;
	/** tv, without specials. */
	seasons: Array<{ number: number; episodes: number; airDate: string | null }>;
};

/** One TitleWatch per Title; the Topic is attached once a release is found. */
export const titleWatches = pgTable(
	"title_watches",
	{
		id: text("id").primaryKey(),
		topicUrl: text("topic_url"),
		titleId: text("title_id"),
		kind: text("kind").$type<TitleWatchKind>(),
		watch: text("watch").$type<TitleWatchState>().notNull(),
		source: text("source").$type<TitleWatchSource>().notNull(),
		season: integer("season"),
		titleName: text("title_name"),
		poster: text("poster"),
		year: integer("year"),
		size: bigint({ mode: "number" }),
		registeredAt: timestamp("registered_at", { withTimezone: true }),
		contentHash: text("content_hash"),
		qbHash: text("qb_hash"),
		lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
		lastChangedAt: timestamp("last_changed_at", { withTimezone: true }),
		lastError: text("last_error"),
		waitingOutcome: text("waiting_outcome").$type<TitleWatchWaitingOutcome>(),
		waitingOutcomeDetail: text("waiting_outcome_detail"),
		/** The person's own rules for this Title; null = the general rules. */
		wanted: jsonb("wanted").$type<WantedRelease>(),
		/** Topics never to pick again (the release the person already has). */
		ignoredTopics: jsonb("ignored_topics")
			.$type<string[]>()
			.notNull()
			.default([]),
		/** Tracker title of the attached release. */
		releaseTitle: text("release_title"),
		findings: jsonb("findings").$type<WaitingFindings>(),
		schedule: jsonb("schedule").$type<TitleSchedule>(),
		/** Episodes downloaded out of the season total. */
		episodes: jsonb("episodes").$type<{ have: number; total: number }>(),
		/** When the attached series pack was seen complete and fully downloaded. */
		packDownloadedAt: timestamp("pack_downloaded_at", { withTimezone: true }),
		/** Who completed the watch; null on rows completed before this was recorded. */
		completedBy: text("completed_by").$type<"auto" | "user">(),
		/** Brought back by the person: never completed automatically again. */
		keepWatching: boolean("keep_watching").notNull().default(false),
		createdAt: timestamp("created_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(table) => [unique("title_watches_topic_url_unique").on(table.topicUrl)],
);
