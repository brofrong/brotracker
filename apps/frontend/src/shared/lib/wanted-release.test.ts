import { describe, expect, it } from "vitest";

import { daysUntil, formatDay } from "./relative-time";
import {
	describeRules,
	EMPTY_WANTED_FORM,
	fromWantedForm,
	isPresetApplied,
	isSizeRangeValid,
	RESOLUTION_CHOICES,
	togglePreset,
	toWantedForm,
} from "./wanted-release";

const t = (key: string, options?: Record<string, unknown>) =>
	options ? `${key}(${Object.values(options).join(",")})` : key;

const RULES = {
	checkIntervalHours: 24,
	minResolution: "1080p",
	hdrOnly: false,
	requireRussianVoice: true,
} as const;

describe("wanted release form", () => {
	it("an untouched form means the general rules", () => {
		expect(fromWantedForm(EMPTY_WANTED_FORM)).toBeNull();
		expect(toWantedForm(null)).toEqual(EMPTY_WANTED_FORM);
	});

	it.each(RESOLUTION_CHOICES.filter((choice) => choice !== "general"))(
		"survives a round trip: %s",
		(resolution) => {
			const form = {
				...EMPTY_WANTED_FORM,
				resolution,
				hdr: "sdr" as const,
				maxSizeGb: 20,
				includeWords: "Кубик в Кубе, remux",
				trackers: ["kinozal" as const],
			};
			expect(toWantedForm(fromWantedForm(form))).toEqual(form);
		},
	);

	it("splits words by comma and drops blanks and repeats", () => {
		expect(
			fromWantedForm({
				...EMPTY_WANTED_FORM,
				includeWords: " remux ,, Кубик в Кубе, remux",
			})?.includeWords,
		).toEqual(["remux", "Кубик в Кубе"]);
	});

	it("refuses sizes the wrong way round", () => {
		expect(isSizeRangeValid({ minSizeGb: 30, maxSizeGb: 10 })).toBe(false);
		expect(isSizeRangeValid({ minSizeGb: 30, maxSizeGb: null })).toBe(true);
	});
});

describe("describeRules", () => {
	it("general rules", () => {
		expect(describeRules(RULES, null, t)).toEqual([
			"rules.minResolution(1080p)",
			"rules.voice",
		]);
	});

	it("own rules win, the rest stays general", () => {
		expect(
			describeRules(
				RULES,
				fromWantedForm({
					...EMPTY_WANTED_FORM,
					resolution: "4K",
					hdr: "hdr",
					maxSizeGb: 80,
					excludeWords: "cam",
					trackers: ["rutor"],
				}),
				t,
			),
		).toEqual([
			"4K",
			"rules.hdr",
			"rules.voice",
			"rules.maxSize(80)",
			"rules.exclude(cam)",
			"tracker.rutor",
		]);
	});
});

describe("days", () => {
	const now = new Date(2026, 11, 23, 23, 30);

	it("counts calendar days, not hours", () => {
		expect(daysUntil("2026-12-24", now)).toBe(1);
		expect(daysUntil("2026-12-23", now)).toBe(0);
	});

	it("near days are relative, far ones are dates", () => {
		expect(formatDay("2026-12-24", now, "ru-RU")).toBe("завтра");
		expect(formatDay("2027-03-05", now, "ru-RU")).toBe("5 марта");
		expect(formatDay("2028-03-05", now, "ru-RU")).toContain("5 марта 2028");
	});
});

describe("presets", () => {
	it("puts a preset on and takes back only its own fields", () => {
		const form = { ...EMPTY_WANTED_FORM, excludeWords: "Extended" };
		const applied = togglePreset(form, "compact");
		expect(applied).toEqual({
			...form,
			resolution: "=1080p",
			maxSizeGb: 15,
		});
		expect(isPresetApplied(applied, "compact")).toBe(true);
		expect(isPresetApplied(applied, "uhd")).toBe(false);
		expect(togglePreset(applied, "compact")).toEqual(form);
	});
});
