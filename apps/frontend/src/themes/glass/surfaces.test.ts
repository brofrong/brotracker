import { describe, expect, it } from "vitest";

import { contrast, hexToRgb, mix } from "#/shared/lib/color";

import { BACKDROP_PHOTO_RANGE, GLASS_SURFACES } from "./surfaces";

const BLACK = hexToRgb("#000000");
const WHITE = hexToRgb("#ffffff");

describe.each(["light", "dark"] as const)("glass surfaces, %s", (side) => {
	const surfaces = GLASS_SURFACES[side];

	it("keeps all text readable on overlays, whatever is behind them", () => {
		for (const behind of [BLACK, WHITE]) {
			const tone = mix(
				behind,
				hexToRgb(surfaces.overlay.color),
				surfaces.overlay.alpha,
			);
			for (const text of [surfaces.textPrimary, surfaces.textSecondary]) {
				expect(contrast(hexToRgb(text), tone)).toBeGreaterThanOrEqual(4.5);
			}
		}
	});

	it("keeps sidebar text readable over a title's darkened backdrop photo", () => {
		for (const behind of BACKDROP_PHOTO_RANGE.map(hexToRgb)) {
			const tone = mix(
				behind,
				hexToRgb(surfaces.panel.color),
				surfaces.panel.alpha,
			);
			expect(
				contrast(hexToRgb(surfaces.textSecondary), tone),
			).toBeGreaterThanOrEqual(4.5);
		}
	});
});
