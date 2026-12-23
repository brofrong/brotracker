import { describe, expect, it } from "vitest";

import { oklchToRgb } from "./color";
import { posterHue } from "./poster-hue";

/** RGBA pixels: `count` of each OKLCH color. */
function pixels(...areas: [count: number, l: number, c: number, h: number][]) {
	return areas.flatMap(([count, l, c, h]) => {
		const [r, g, b] = oklchToRgb({ l, c, h }).map(Math.round);
		return Array.from({ length: count }, () => [r, g, b, 255]).flat();
	}) as number[];
}

/** Degrees between the found hue and the expected one, across 0° too. */
const missBy = (hue: number | null, expected: number) => {
	const gap = Math.abs((hue ?? Number.NaN) - expected) % 360;
	return Math.min(gap, 360 - gap);
};

describe("posterHue", () => {
	it("finds the main color, across the 0° seam too", () => {
		expect(
			missBy(
				posterHue(pixels([80, 0.5, 0.12, 200], [20, 0.5, 0.12, 100])),
				200,
			),
		).toBeLessThanOrEqual(8);
		expect(
			missBy(posterHue(pixels([50, 0.5, 0.15, 356], [50, 0.5, 0.15, 4])), 0),
		).toBeLessThanOrEqual(8);
	});

	it("ignores black, white and gray areas", () => {
		expect(
			missBy(
				posterHue(
					pixels([500, 0.05, 0.02, 30], [300, 0.99, 0, 0], [60, 0.5, 0.1, 280]),
				),
				280,
			),
		).toBeLessThanOrEqual(8);
	});

	it("lets another color win over as much skin", () => {
		expect(
			missBy(posterHue(pixels([55, 0.6, 0.09, 50], [45, 0.5, 0.09, 230])), 230),
		).toBeLessThanOrEqual(8);
	});

	it("is null for a black and white poster", () => {
		expect(posterHue(pixels([99, 0.5, 0, 0], [1, 0.5, 0.2, 30]))).toBeNull();
	});
});
