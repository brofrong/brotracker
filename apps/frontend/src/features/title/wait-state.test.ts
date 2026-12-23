import { describe, expect, it } from "vitest";

import {
	canWaitFor,
	canWaitForOther,
	confettiColors,
	nextAction,
	parseCssDuration,
	releaseNote,
	showsWatchPanel,
	type TitleWatchState,
	waitButtonState,
	waitingAnswer,
} from "./wait-state";

const t = (key: string, options?: Record<string, unknown>) =>
	options ? `${key}(${Object.values(options).join(",")})` : key;

describe("waitButtonState", () => {
	it("offers to add when there is no watch", () => {
		expect(waitButtonState(null)).toEqual({ kind: "add" });
	});

	const cases: Array<[TitleWatchState, ReturnType<typeof waitButtonState>]> = [
		["off", { kind: "add" }],
		["waiting", { kind: "waiting" }],
		["downloading", { kind: "stage", stage: "downloading" }],
		["tracking", { kind: "stage", stage: "tracking" }],
		["paused", { kind: "stage", stage: "tracking" }],
		["completed", { kind: "stage", stage: "completed" }],
	];

	for (const [watch, expected] of cases) {
		it(`maps ${watch}`, () => {
			expect(waitButtonState({ watch })).toEqual(expected);
		});
	}
});

describe("nextAction", () => {
	it("waits from the add state", () => {
		expect(nextAction({ kind: "add" })).toBe("wait");
	});

	it("removes from the waiting state", () => {
		expect(nextAction({ kind: "waiting" })).toBe("remove");
	});

	it("does nothing for later stages", () => {
		for (const stage of ["downloading", "tracking", "completed"] as const) {
			expect(nextAction({ kind: "stage", stage })).toBe("none");
		}
	});
});

describe("canWaitForOther", () => {
	it("is for a film that is downloading or downloaded", () => {
		const can = (kind: "films" | "tv", watch: TitleWatchState) =>
			canWaitForOther({ kind, watch });
		expect(can("films", "downloading")).toBe(true);
		expect(can("films", "completed")).toBe(true);
		expect(can("films", "waiting")).toBe(false);
		expect(can("tv", "completed")).toBe(false);
		expect(canWaitForOther(null)).toBe(false);
	});
});

describe("waitingAnswer", () => {
	const none = {
		waitingOutcome: null,
		waitingOutcomeDetail: null,
		lastError: null,
	};

	it("covers no check, a failed add and an outcome", () => {
		expect(waitingAnswer(none, t)).toEqual({
			text: "notChecked",
			variant: "neutral",
		});
		expect(waitingAnswer({ ...none, lastError: "boom" }, t)).toEqual({
			text: "boom",
			variant: "error",
		});
		expect(
			waitingAnswer(
				{
					...none,
					waitingOutcome: "below-resolution",
					waitingOutcomeDetail: "720p",
				},
				t,
			),
		).toEqual({ text: "outcome.below-resolution(720p)", variant: "warning" });
	});

	it("names no resolution when none was parsed", () => {
		expect(
			waitingAnswer({ ...none, waitingOutcome: "below-resolution" }, t).text,
		).toBe("outcome.belowResolutionUnknown()");
	});
});

describe("releaseNote", () => {
	const now = new Date("2026-12-23T12:00:00Z");
	const note = (releaseDate: string | null, digitalDate: string | null) =>
		releaseNote(
			{
				fetchedAt: "2026-12-23T00:00:00Z",
				status: null,
				releaseDate,
				digitalDate,
				nextEpisode: null,
				lastEpisode: null,
				seasons: [],
			},
			t,
			now,
			"ru-RU",
		);

	it("goes from the premiere to the home release to what is out", () => {
		expect(note("2026-12-25", "2027-02-01")).toBe("waitingFor(послезавтра)");
		expect(note("2026-12-01", "2026-12-26")).toBe("digitalOn(через 3 дня)");
		expect(note("2026-10-01", "2026-12-20")).toBe("releasedOn(3 дня назад)");
		expect(note(null, null)).toBeNull();
	});
});

describe("canWaitFor", () => {
	it("allows tmdb titles with a facet and full metadata", () => {
		expect(
			canWaitFor({ titleId: "tmdb:movie:1", facet: "films", metaStatus: "ok" }),
		).toBe(true);
	});

	it("rejects non-tmdb ids", () => {
		expect(
			canWaitFor({ titleId: "rt:123", facet: "films", metaStatus: "ok" }),
		).toBe(false);
	});

	it("rejects titles without a facet", () => {
		expect(
			canWaitFor({ titleId: "tmdb:movie:1", facet: null, metaStatus: "ok" }),
		).toBe(false);
	});

	it("rejects degraded or empty metadata", () => {
		expect(
			canWaitFor({ titleId: "tmdb:tv:1", facet: "tv", metaStatus: "degraded" }),
		).toBe(false);
		expect(
			canWaitFor({ titleId: "tmdb:tv:1", facet: "tv", metaStatus: "empty" }),
		).toBe(false);
	});
});

describe("parseCssDuration", () => {
	it("parses milliseconds", () => {
		expect(parseCssDuration("410ms", 300)).toBe(410);
	});

	it("parses seconds with whitespace", () => {
		expect(parseCssDuration(" 0.25s ", 300)).toBe(250);
	});

	it("falls back on empty or garbage values", () => {
		expect(parseCssDuration("", 300)).toBe(300);
		expect(parseCssDuration("fast", 300)).toBe(300);
	});
});

describe("confettiColors", () => {
	it("keeps hex colours in token order", () => {
		const tokens: Record<string, string> = {
			"--a": "#0171E3",
			"--b": " #EB6E00 ",
			"--c": "",
			"--d": "light-dark(#000, #fff)",
			"--e": "#abc",
		};
		expect(
			confettiColors(
				(name) => tokens[name] ?? "",
				["--a", "--b", "--c", "--d", "--e"],
			),
		).toEqual(["#0171E3", "#EB6E00", "#abc"]);
	});
});

describe("showsWatchPanel", () => {
	it("shows «Следить» for a series without a watch or with a topic watch", () => {
		expect(showsWatchPanel("tv", null)).toBe(true);
		for (const watch of ["tracking", "paused", "off", "completed"] as const) {
			expect(showsWatchPanel("tv", { watch })).toBe(true);
		}
	});

	it("hides it while the series is waiting for a release", () => {
		expect(showsWatchPanel("tv", { watch: "waiting" })).toBe(false);
	});

	it("never for films", () => {
		expect(showsWatchPanel("films", null)).toBe(false);
		expect(showsWatchPanel(null, null)).toBe(false);
	});
});
