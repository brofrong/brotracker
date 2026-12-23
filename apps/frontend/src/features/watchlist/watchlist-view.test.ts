import { describe, expect, it } from "vitest";

import { formatRelativeTime } from "#/shared/lib/relative-time";

import {
	attentionEntries,
	attentionOf,
	calendarNote,
	eventDisplay,
	groupByStage,
	hasActiveDownload,
	nextCheckText,
	recentFinds,
	stageOf,
	upcomingEntries,
	waitingStatus,
	waitingStatusDisplay,
	type WatchlistItem,
	type WatchlistOverview,
} from "./watchlist-view";

type Watch = WatchlistItem["watch"];
type Transfer = NonNullable<WatchlistItem["transfer"]>;

function transfer(progress: number): Transfer {
	return {
		hash: "h",
		progress,
		stateKind: "downloading",
		stateLabel: "Downloading",
		downloadSpeed: 0,
		etaSeconds: 0,
	};
}

describe("stageOf", () => {
	const cases: Array<[Watch, Transfer | null, string]> = [
		["waiting", null, "waiting"],
		["downloading", null, "downloading"],
		["downloading", transfer(1), "downloading"],
		["tracking", null, "tracking"],
		["tracking", transfer(1), "tracking"],
		["tracking", transfer(0.4), "downloading"],
		["paused", null, "tracking"],
		["paused", transfer(0.4), "downloading"],
		["completed", null, "completed"],
		["completed", transfer(1), "completed"],
	];

	for (const [watch, t, expected] of cases) {
		it(`maps ${watch} with progress ${t?.progress ?? "none"} to ${expected}`, () => {
			expect(stageOf({ watch, transfer: t })).toBe(expected);
		});
	}
});

describe("groupByStage", () => {
	it("groups items and keeps their order inside a group", () => {
		const items = [
			{ id: "a", watch: "waiting" as Watch, transfer: null },
			{ id: "b", watch: "tracking" as Watch, transfer: transfer(0.4) },
			{ id: "c", watch: "completed" as Watch, transfer: null },
			{ id: "d", watch: "waiting" as Watch, transfer: null },
			{ id: "e", watch: "paused" as Watch, transfer: null },
			{ id: "f", watch: "downloading" as Watch, transfer: transfer(0.1) },
		];

		const groups = groupByStage(items);

		expect(groups.waiting.map((item) => item.id)).toEqual(["a", "d"]);
		expect(groups.downloading.map((item) => item.id)).toEqual(["b", "f"]);
		expect(groups.tracking.map((item) => item.id)).toEqual(["e"]);
		expect(groups.completed.map((item) => item.id)).toEqual(["c"]);
	});

	it("returns every stage, empty when nothing matches", () => {
		expect(groupByStage([])).toEqual({
			waiting: [],
			downloading: [],
			tracking: [],
			completed: [],
		});
	});
});

describe("hasActiveDownload", () => {
	it("is true when any item is in the downloading stage", () => {
		expect(
			hasActiveDownload([
				{ watch: "waiting", transfer: null },
				{ watch: "tracking", transfer: transfer(0.5) },
			]),
		).toBe(true);
	});

	it("is false otherwise", () => {
		expect(
			hasActiveDownload([
				{ watch: "waiting", transfer: null },
				{ watch: "completed", transfer: transfer(1) },
			]),
		).toBe(false);
	});

	it("is false for a downloading film whose torrent is gone from qB", () => {
		expect(hasActiveDownload([{ watch: "downloading", transfer: null }])).toBe(
			false,
		);
	});

	it("is true for a downloading film with a transfer", () => {
		expect(
			hasActiveDownload([{ watch: "downloading", transfer: transfer(0.2) }]),
		).toBe(true);
	});
});

describe("waitingStatus", () => {
	it("shows the outcome when there is one", () => {
		expect(
			waitingStatus({
				waitingOutcome: "below-resolution",
				waitingOutcomeDetail: "720p",
				lastError: null,
			}),
		).toEqual({ kind: "outcome", outcome: "below-resolution", detail: "720p" });
	});

	it("prefers the outcome over a stale error", () => {
		expect(
			waitingStatus({
				waitingOutcome: "search-failed",
				waitingOutcomeDetail: null,
				lastError: "boom",
			}),
		).toEqual({ kind: "outcome", outcome: "search-failed", detail: null });
	});

	it("falls back to the last error when the outcome was cleared", () => {
		expect(
			waitingStatus({
				waitingOutcome: null,
				waitingOutcomeDetail: null,
				lastError: "qBittorrent unreachable",
			}),
		).toEqual({ kind: "error", message: "qBittorrent unreachable" });
	});

	it("reports not checked yet when there is nothing", () => {
		expect(
			waitingStatus({
				waitingOutcome: null,
				waitingOutcomeDetail: null,
				lastError: null,
			}),
		).toEqual({ kind: "unchecked" });
	});
});

describe("formatRelativeTime", () => {
	const now = new Date("2026-10-17T12:00:00Z");

	it("formats minutes in the past", () => {
		expect(formatRelativeTime("2026-10-17T11:55:00Z", now, "en-US")).toBe(
			"5 minutes ago",
		);
	});

	it("formats hours in Russian", () => {
		expect(formatRelativeTime("2026-10-17T09:00:00Z", now, "ru-RU")).toBe(
			"3 часа назад",
		);
	});

	it("formats days", () => {
		expect(formatRelativeTime("2026-10-15T12:00:00Z", now, "en-US")).toBe(
			"2 days ago",
		);
	});

	it("says now for very recent times", () => {
		expect(formatRelativeTime("2026-10-17T11:59:50Z", now, "en-US")).toBe(
			"now",
		);
	});
});

describe("waitingStatusDisplay", () => {
	const COPY: Record<string, string> = {
		"outcome.no-releases": "Раздач пока нет",
		"outcome.below-resolution": "Есть только {{best}} — ниже порога",
		"outcome.belowResolutionUnknown":
			"Есть только раздачи без указанного разрешения — пропущены",
		"outcome.search-failed": "Трекеры недоступны — повторю позже",
		notChecked: "ещё не проверялось",
	};
	const fakeT = (key: string, options?: Record<string, unknown>) =>
		(COPY[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
			String(options?.[name] ?? ""),
		);

	it("names the best resolution when it is known", () => {
		expect(
			waitingStatusDisplay(
				{ kind: "outcome", outcome: "below-resolution", detail: "720p" },
				fakeT,
			),
		).toEqual({ text: "Есть только 720p — ниже порога", variant: "warning" });
	});

	it("says the resolution is unknown when there is no detail", () => {
		expect(
			waitingStatusDisplay(
				{ kind: "outcome", outcome: "below-resolution", detail: null },
				fakeT,
			),
		).toEqual({
			text: "Есть только раздачи без указанного разрешения — пропущены",
			variant: "warning",
		});
	});

	it("marks a search failure as an error", () => {
		expect(
			waitingStatusDisplay(
				{ kind: "outcome", outcome: "search-failed", detail: null },
				fakeT,
			),
		).toEqual({ text: "Трекеры недоступны — повторю позже", variant: "error" });
	});

	it("shows other outcomes as warnings", () => {
		expect(
			waitingStatusDisplay(
				{ kind: "outcome", outcome: "no-releases", detail: null },
				fakeT,
			),
		).toEqual({ text: "Раздач пока нет", variant: "warning" });
	});

	it("shows the raw error message", () => {
		expect(
			waitingStatusDisplay({ kind: "error", message: "qB down" }, fakeT),
		).toEqual({ text: "qB down", variant: "error" });
	});

	it("shows not checked yet as neutral", () => {
		expect(waitingStatusDisplay({ kind: "unchecked" }, fakeT)).toEqual({
			text: "ещё не проверялось",
			variant: "neutral",
		});
	});
});

const NOW = new Date("2026-12-23T12:00:00Z");
const CLOCK = { now: NOW, bcp47: "ru-RU" };
const keyT = (key: string, options?: Record<string, unknown>) =>
	options ? `${key}(${Object.values(options).join(",")})` : key;

type Schedule = NonNullable<WatchlistItem["schedule"]>;

function schedule(overrides: Partial<Schedule> = {}): Schedule {
	return {
		fetchedAt: "2026-12-23T00:00:00Z",
		status: null,
		releaseDate: null,
		digitalDate: null,
		nextEpisode: null,
		lastEpisode: null,
		seasons: [],
		...overrides,
	};
}

function item(overrides: Partial<WatchlistItem> = {}): WatchlistItem {
	return {
		id: "w1",
		titleId: "tmdb:movie:1",
		kind: "films",
		name: "Фильм",
		poster: null,
		year: 2026,
		season: null,
		watch: "waiting",
		topicUrl: null,
		lastCheckedAt: null,
		lastChangedAt: null,
		lastError: null,
		waitingOutcome: null,
		waitingOutcomeDetail: null,
		episodes: null,
		transfer: null,
		createdAt: "2026-12-01T00:00:00Z",
		wanted: null,
		releaseTitle: null,
		findings: null,
		schedule: null,
		isPackDownloaded: false,
		nextSeason: null,
		nextCheckAt: null,
		completedBy: null,
		keepWatching: false,
		...overrides,
	};
}

const nextEpisode = {
	season: 2,
	episode: 5,
	airDate: "2026-12-25",
	name: null,
};

describe("upcomingEntries", () => {
	it("sorts what is ahead and drops past, completed and dateless watches", () => {
		const entries = upcomingEntries(
			[
				item({
					id: "film",
					schedule: schedule({
						releaseDate: "2026-11-01",
						digitalDate: "2027-01-15",
					}),
				}),
				item({
					id: "series",
					kind: "tv",
					watch: "tracking",
					schedule: schedule({ nextEpisode }),
				}),
				item({
					id: "past",
					schedule: schedule({ digitalDate: "2026-12-01" }),
				}),
				item({
					id: "done",
					kind: "tv",
					watch: "completed",
					schedule: schedule({ nextEpisode }),
				}),
				item({ id: "unknown" }),
			],
			NOW,
		);
		expect(entries.map((entry) => [entry.item.id, entry.what.kind])).toEqual([
			["series", "episode"],
			["film", "digital"],
		]);
	});

	it("names the premiere first while the film is not out at all", () => {
		const [entry] = upcomingEntries(
			[
				item({
					schedule: schedule({
						releaseDate: "2027-01-10",
						digitalDate: "2027-03-01",
					}),
				}),
			],
			NOW,
		);
		expect(entry).toMatchObject({
			date: "2027-01-10",
			what: { kind: "premiere" },
		});
	});

	it("does not announce a film that is already found", () => {
		expect(
			upcomingEntries(
				[
					item({
						watch: "downloading",
						schedule: schedule({ digitalDate: "2027-01-10" }),
					}),
				],
				NOW,
			),
		).toEqual([]);
	});
});

describe("attentionOf", () => {
	const longOut = schedule({ digitalDate: "2026-11-01" });

	it("is quiet about a film that is simply not out yet", () => {
		expect(
			attentionOf(
				item({
					waitingOutcome: "no-releases",
					schedule: schedule({ digitalDate: "2027-01-10" }),
				}),
				NOW,
				true,
			),
		).toBeNull();
	});

	it("tells too strict rules from no releases at all", () => {
		expect(
			attentionOf(
				item({ waitingOutcome: "no-hdr", schedule: longOut }),
				NOW,
				true,
			),
		).toBe("rules-too-strict");
		expect(
			attentionOf(
				item({ waitingOutcome: "no-releases", schedule: longOut }),
				NOW,
				true,
			),
		).toBe("nothing-found");
	});

	it("reports trackers that are down whatever the dates", () => {
		expect(
			attentionOf(item({ waitingOutcome: "search-failed" }), NOW, true),
		).toBe("trackers-down");
	});

	it("reports a missing transfer only when the engine shows others", () => {
		const lost = item({ watch: "downloading" });
		expect(attentionOf(lost, NOW, true)).toBe("transfer-missing");
		expect(attentionOf(lost, NOW, false)).toBeNull();
		expect(
			attentionOf(
				item({ watch: "tracking", kind: "tv", isPackDownloaded: true }),
				NOW,
				true,
			),
		).toBeNull();
	});

	it("reports a stalled download but not a stalled seed", () => {
		const stalled = { ...transfer(0.4), stateKind: "stalled" as const };
		expect(
			attentionOf(item({ watch: "downloading", transfer: stalled }), NOW, true),
		).toBe("no-seeds");
		expect(
			attentionOf(
				item({ watch: "tracking", transfer: { ...stalled, progress: 1 } }),
				NOW,
				true,
			),
		).toBeNull();
	});

	it("never bothers about paused and completed", () => {
		for (const watch of ["paused", "completed"] as const) {
			expect(
				attentionOf(item({ watch, lastError: "boom" }), NOW, true),
			).toBeNull();
		}
	});

	it("takes an engine without a single transfer for a stopped one", () => {
		expect(attentionEntries([item({ watch: "downloading" })], NOW)).toEqual([]);
	});
});

type NewsEvent = WatchlistOverview["news"][number];

describe("recentFinds", () => {
	const event = (overrides: Partial<NewsEvent>): NewsEvent => ({
		id: "e",
		titleId: "tmdb:movie:1",
		topicUrl: null,
		kind: "downloaded",
		previousSize: null,
		newSize: null,
		message: null,
		createdAt: "2026-12-22T00:00:00Z",
		name: "Фильм",
		poster: null,
		...overrides,
	});

	it("keeps the latest good news of each Title", () => {
		const news = [
			event({ id: "a" }),
			event({ id: "b", kind: "download-started" }),
			event({ id: "c", titleId: "tmdb:movie:2", kind: "check-failed" }),
			event({
				id: "d",
				titleId: "tmdb:movie:3",
				createdAt: "2026-10-01T00:00:00Z",
			}),
			event({ id: "e", titleId: "tmdb:tv:4", kind: "torrent-updated" }),
		];
		expect(recentFinds(news, NOW, 5).map(({ id }) => id)).toEqual(["a", "e"]);
		expect(recentFinds(news, NOW, 1)).toHaveLength(1);
	});
});

describe("eventDisplay", () => {
	const plain = { message: null, previousSize: null, newSize: null };

	it("spells out a search result with its detail", () => {
		expect(
			eventDisplay(
				{ ...plain, kind: "search-result", message: "below-resolution:720p" },
				keyT,
			),
		).toEqual({
			text: "event.search-result(outcome.below-resolution(720p))",
			detail: null,
			variant: "neutral",
		});
	});

	it("keeps the error of a failure as the second line", () => {
		expect(
			eventDisplay({ ...plain, kind: "add-failed", message: "boom" }, keyT),
		).toEqual({ text: "event.add-failed", detail: "boom", variant: "error" });
	});

	it("names the sizes of an update only when they read differently", () => {
		const updated = (previousSize: number, newSize: number) =>
			eventDisplay(
				{ kind: "torrent-updated", message: null, previousSize, newSize },
				keyT,
			).text;
		const GB = 1024 ** 3;
		expect(updated(55.1 * GB, 55.1 * GB + 1024)).toBe("event.torrent-updated");
		expect(updated(8.4 * GB, 11.2 * GB)).toContain(
			"event.torrent-updated-size",
		);
	});
});

describe("calendarNote", () => {
	it("names the next episode", () => {
		expect(
			calendarNote(
				item({
					kind: "tv",
					watch: "tracking",
					schedule: schedule({ nextEpisode }),
				}),
				keyT,
				CLOCK,
			),
		).toBe("tracking.nextEpisode(2,5,послезавтра)");
	});

	it("tells a break between seasons from the end of the series", () => {
		const series = { kind: "tv", watch: "tracking", isPackDownloaded: true };
		expect(
			calendarNote(
				item({
					...(series as Partial<WatchlistItem>),
					schedule: schedule({ status: "Returning Series" }),
				}),
				keyT,
				CLOCK,
			),
		).toBe("tracking.between");
		expect(
			calendarNote(
				item({
					...(series as Partial<WatchlistItem>),
					schedule: schedule({ status: "Ended" }),
				}),
				keyT,
				CLOCK,
			),
		).toBe("tracking.kept");
		expect(
			calendarNote(
				item({
					...(series as Partial<WatchlistItem>),
					isPackDownloaded: false,
					schedule: schedule({ status: "Ended" }),
				}),
				keyT,
				CLOCK,
			),
		).toBe("tracking.over");
	});

	it("says when a waiting film came out", () => {
		expect(
			calendarNote(
				item({ schedule: schedule({ releaseDate: "2026-12-20" }) }),
				keyT,
				CLOCK,
			),
		).toBe("releasedOn(3 дня назад)");
	});

	it("is silent without TMDB data", () => {
		expect(calendarNote(item(), keyT, CLOCK)).toBeNull();
	});
});

describe("nextCheckText", () => {
	it("covers paused, completed, due and planned checks", () => {
		const text = (watch: Watch, nextCheckAt: string | null) =>
			nextCheckText({ watch, nextCheckAt }, keyT, CLOCK);
		expect(text("paused", null)).toBe("details.paused");
		expect(text("completed", null)).toBe("details.notChecked");
		expect(text("waiting", "2026-12-23T11:00:00Z")).toBe("details.soonCheck");
		expect(text("waiting", "2026-12-23T17:00:00Z")).toBe("через 5 часов");
	});
});
