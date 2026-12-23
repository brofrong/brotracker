import type { PresetKind } from "../settings/downloads-config";

export type Granularity = "day" | "week" | "month";

export type SpeedRange = { min: number; avg: number; max: number };

/** All-time engine counters at some moment. */
export type Counters = { downloadedBytes: number; uploadedBytes: number };

/** One bar of the traffic charts: local days `[start, end]`, inclusive. */
export type TrafficBucket = {
	start: string;
	end: string;
	/** Null = not recorded (never a stand-in for "nothing happened"). */
	downloadedBytes: number | null;
	uploadedBytes: number | null;
	/** True when the bucket's first or last days have no records: it moved at least this much. */
	isPartial: boolean;
	/** All-time upload / download ratio at the last record of the bucket. */
	ratio: number | null;
	downloadSpeed: SpeedRange | null;
	uploadSpeed: SpeedRange | null;
};

/** Average speeds of one weekday hour, idle time included. */
export type HourCell = {
	/** ISO weekday: 1 = Monday. */
	weekday: number;
	hour: number;
	downloadSpeed: number;
	uploadSpeed: number;
};

export type TrafficReport = {
	from: string;
	to: string;
	granularity: Granularity;
	buckets: TrafficBucket[];
	totals: (Counters & { ratio: number | null }) | null;
	/** The equally long stretch right before `from`; null when not recorded. */
	previous: Counters | null;
	/** Part of `totals` that fell between two records and has no day. */
	unassigned: Counters;
	allTime: (Counters & { ratio: number | null }) | null;
	hours: HourCell[];
	busiestHour: { hour: number; averageSpeed: number } | null;
	/** First hour of hourly records; earlier days are UTC days. */
	hourlySince: string | null;
	/** First day with counters. */
	recordedSince: string | null;
};

export type LibraryKind = PresetKind | "unknown";
export type LibraryTracker = "rutracker" | "kinozal" | "rutor" | "none";
export type LibraryResolution = "4K" | "1080p" | "720p" | "SD" | "unknown";
export type LibraryHdr = "HDR" | "SDR" | "unknown";

export type Slice<K extends string = string> = {
	key: K;
	count: number;
	sizeBytes: number;
};

export type LibraryTorrent = {
	infoHash: string;
	name: string;
	sizeBytes: number;
	uploadedBytes: number;
	isRemoved: boolean;
};

export type LibraryReport = {
	count: number;
	sizeBytes: number;
	byKind: Slice<LibraryKind>[];
	byResolution: Slice<LibraryResolution>[];
	byHdr: Slice<LibraryHdr>[];
	byTracker: Slice<LibraryTracker>[];
	largest: LibraryTorrent[];
	mostUploaded: LibraryTorrent[];
	/** Per-torrent uploads are counted from here; null before the first look. */
	uploadsSince: string | null;
	/** Library torrents with few seeds when their tracker page was last seen. */
	rare: {
		count: number;
		rarest: { name: string; seeds: number; seenAt: string } | null;
	};
	/** Every release the trackers have shown us so far. */
	catalog: { count: number; sizeBytes: number };
};

export type DiskForecast =
	/** Free space shrinks: about `days` left at the pace of the last `basedOnDays`. */
	| {
			kind: "fills";
			days: number;
			/** The local day it runs out. */
			date: string;
			bytesPerDay: number;
			basedOnDays: number;
	  }
	/** Free space holds or grows. */
	| { kind: "stable"; basedOnDays: number }
	/** Fewer than `MIN_FORECAST_DAYS` of records. */
	| { kind: "collecting" };

export type DiskReport = {
	freeBytes: number | null;
	totalBytes: number | null;
	/** Free space at the end of each local day; days without records are left out. */
	days: { date: string; freeBytes: number }[];
	since: string | null;
	forecast: DiskForecast;
};

export type WaitRecord = {
	name: string | null;
	seconds: number;
};

export type WorkerReliability = {
	workerId: string;
	runs: number;
	succeeded: number;
	averageSeconds: number | null;
	/** Oldest first. */
	recent: {
		startedAt: string;
		succeeded: boolean;
		error: string | null;
	}[];
};

export type AutomationReport = {
	/** Titles whose release was found while they were waiting. */
	fulfilled: number;
	waitingNow: number;
	/** Over the Titles still on the list; removing one drops its wait. */
	waits: {
		count: number;
		medianSeconds: number;
		fastest: WaitRecord;
		slowest: WaitRecord;
	} | null;
	medianDownloadSeconds: number | null;
	longestWaiting: WaitRecord | null;
	/** New versions of tracked releases picked up. */
	updatesFound: number;
	workers: WorkerReliability[];
};

export type DatedValue = { date: string; value: number };

export type RecordsReport = {
	bestDownloadDay: DatedValue | null;
	bestUploadDay: DatedValue | null;
	peakDownloadSpeed: DatedValue | null;
	peakUploadSpeed: DatedValue | null;
	/** Longest run of days in a row with something uploaded. */
	uploadStreak: { days: number; from: string; to: string } | null;
	/** All uploads measured in average library films. */
	uploadedInFilms: { count: number; filmBytes: number } | null;
};

export type SpeedTotals = {
	min: number | null;
	max: number | null;
	sum: number;
	samples: number;
};

export type HourTotals = {
	weekday: number;
	hour: number;
	samples: number;
	sumDownloadSpeed: number;
	sumUploadSpeed: number;
};

export type WaitingFacts = Omit<AutomationReport, "workers">;

export type StatsRepository = {
	/** Counters at local wall-clock moments, in the order given; null = unknown. */
	countersAt(input: {
		moments: string[];
		timezone: string;
		now: Date;
	}): Promise<(Counters | null)[]>;
	latestCounters(): Promise<Counters | null>;
	/** Where records start, as local dates of `timezone`. */
	recordingStart(timezone: string): Promise<{
		/** First UTC day with counters. */
		firstDay: string | null;
		/** First local day with hourly speeds. */
		firstHourlyDay: string | null;
		firstHour: string | null;
	}>;
	speeds(input: {
		from: string;
		to: string;
		timezone: string;
		granularity: Granularity;
	}): Promise<Map<string, { download: SpeedTotals; upload: SpeedTotals }>>;
	hours(input: {
		from: string;
		to: string;
		timezone: string;
	}): Promise<HourTotals[]>;
	library(presets: { id: string; kind: PresetKind }[]): Promise<LibraryReport>;
	disk(input: { timezone: string; now: Date }): Promise<{
		days: { date: string; freeBytes: number }[];
		since: string | null;
		/** Trend of free space over the last month, bytes per day. */
		trend: { bytesPerDay: number; spanDays: number } | null;
		latestFreeBytes: number | null;
	}>;
	waiting(now: Date): Promise<WaitingFacts>;
	workers(): Promise<WorkerReliability[]>;
	peakSpeeds(): Promise<
		Pick<RecordsReport, "peakDownloadSpeed" | "peakUploadSpeed">
	>;
	/** Average size of a film in the library; null without films. */
	averageFilmBytes(
		presets: { id: string; kind: PresetKind }[],
	): Promise<number | null>;
};

export type StatsDeps = {
	repo: StatsRepository;
	loadPresets: () => Promise<{ id: string; kind: PresetKind }[]>;
	/** Size of the downloads disk; null when it can't be read. */
	diskSpace: () => Promise<{ freeBytes: number; totalBytes: number } | null>;
	now: () => Date;
};
