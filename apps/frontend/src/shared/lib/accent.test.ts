import { describe, expect, it } from "vitest";

import { GLASS_SURFACES } from "#/themes/glass/surfaces";

import {
	ACCENT_PRESETS,
	accentColor,
	accentCssVariables,
	type AccentShades,
	canvasTones,
	DEFAULT_ACCENT,
	deriveAccent,
	pageTopColor,
	parseAccent,
	textTones,
} from "./accent";
import { contrast, hexToRgb, mix, type Rgb } from "./color";

const CHANNEL = ["00", "33", "66", "99", "cc", "ff"];
const EVERY_COLOR = [
	...CHANNEL.flatMap((r) =>
		CHANNEL.flatMap((g) => CHANNEL.map((b) => `#${r}${g}${b}`)),
	),
	...ACCENT_PRESETS.map((preset) => preset.color),
].map((color) => ({ color, derived: deriveAccent(color) }));

describe.each(["light", "dark"] as const)("deriveAccent, %s", (side) => {
	/** The colors for which some text and background pair falls below `minimum`. */
	const failing = (
		minimum: number,
		pairs: (shades: AccentShades) => [Rgb, Rgb][],
	) =>
		EVERY_COLOR.filter(({ derived }) =>
			pairs(derived[side]).some(([a, b]) => contrast(a, b) < minimum),
		).map(({ color }) => color);

	it("keeps text on the accent at 4.5:1 or better for any color", () => {
		expect(
			failing(4.5, ({ accent, onAccent }) => [
				[hexToRgb(onAccent), hexToRgb(accent)],
			]),
		).toEqual([]);
	});

	it("never loses text contrast when a filled button is hovered or pressed", () => {
		expect(
			failing(4.5, ({ accent, onAccent, press }) => [
				[hexToRgb(onAccent), mix(hexToRgb(accent), hexToRgb(press), 0.2)],
			]),
		).toEqual([]);
	});

	it("keeps switches, bars and rings at 3:1 against every surface", () => {
		expect(
			failing(3, (shades) =>
				canvasTones(side, shades).map((tone) => [
					hexToRgb(shades.accent),
					tone,
				]),
			),
		).toEqual([]);
	});

	it("keeps accent text readable on every surface, tinted or not", () => {
		expect(
			failing(4.5, (shades) =>
				textTones(side, shades)
					.flatMap((tone) => [
						tone,
						mix(tone, hexToRgb(shades.accent), shades.mutedAlpha),
					])
					.map((background) => [hexToRgb(shades.textAccent), background]),
			),
		).toEqual([]);
	});

	it("keeps body and secondary text readable on the accent glow", () => {
		const { textPrimary, textSecondary } = GLASS_SURFACES[side];
		expect(
			failing(4.5, (shades) =>
				canvasTones(side, shades).flatMap((tone): [Rgb, Rgb][] => [
					[hexToRgb(textPrimary), tone],
					[hexToRgb(textSecondary), tone],
				]),
			),
		).toEqual([]);
	});
});

describe("deriveAccent", () => {
	it("leaves a color that already fits alone", () => {
		expect(deriveAccent("#6d4aff").light.accent).toBe("#6d4aff");
	});
});

describe("parseAccent", () => {
	it("keeps preset names and hex colors", () => {
		expect(parseAccent("teal")).toBe("teal");
		expect(parseAccent("#1A2b3C")).toBe("#1a2b3c");
		expect(parseAccent(" 1a2b3c ")).toBe("#1a2b3c");
		expect(parseAccent("#abc")).toBe("#aabbcc");
	});

	it("rejects anything else", () => {
		expect(parseAccent(null)).toBeNull();
		expect(parseAccent("")).toBeNull();
		expect(parseAccent("#12345")).toBeNull();
		expect(parseAccent("red;background:url(x)")).toBeNull();
	});
});

describe("accentCssVariables", () => {
	it("resolves presets and colors to the same variables", () => {
		const preset = ACCENT_PRESETS[2];
		expect(accentCssVariables(preset.id)).toEqual(
			accentCssVariables(preset.color),
		);
		expect(accentColor(DEFAULT_ACCENT)).toMatch(/^#[0-9a-f]{6}$/);
	});

	it("writes plain hex values only", () => {
		for (const [name, value] of Object.entries(accentCssVariables("teal"))) {
			expect(name).toMatch(/^--brand-[a-z-]+-(light|dark)$/);
			expect(value).toMatch(/^#[0-9a-f]{6}$/);
		}
	});
});

describe("pageTopColor", () => {
	it("follows the mode and the accent, starting from the page color", () => {
		const light = pageTopColor("violet", "light");
		expect(light).not.toBe(pageTopColor("violet", "dark"));
		expect(light).not.toBe(pageTopColor("teal", "light"));
		for (const side of ["light", "dark"] as const) {
			// The bars hold the system's own text: keep them close to the page.
			const page = hexToRgb(GLASS_SURFACES[side].body);
			const bar = hexToRgb(pageTopColor("violet", side));
			expect(contrast(page, bar)).toBeLessThan(1.6);
		}
	});
});
