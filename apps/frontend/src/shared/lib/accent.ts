import {
	BACKDROP_PHOTO_RANGE,
	GLASS_SURFACES,
	type ThemeSide,
} from "../../themes/glass/surfaces";
import {
	contrast,
	hexToRgb,
	mix,
	oklchToRgb,
	type Rgb,
	rgbToHex,
	rgbToOklch,
} from "./color";

/** A preset name or a `#rrggbb` color. */
export type AccentChoice = string;

export const ACCENT_PRESETS = [
	{ id: "violet", color: "#6d4aff" },
	{ id: "blue", color: "#2563eb" },
	{ id: "teal", color: "#0d9488" },
	{ id: "green", color: "#16a34a" },
	{ id: "amber", color: "#f59e0b" },
	{ id: "orange", color: "#ea580c" },
	{ id: "rose", color: "#e11d48" },
	{ id: "graphite", color: "#52525b" },
] as const;

export const DEFAULT_ACCENT: AccentChoice = "violet";

/** What the theme needs to draw one accent in one color mode. */
export type AccentShades = {
	/** Fill of buttons, switches and bars, and the focus ring. */
	accent: string;
	/** Text and icons on that fill. */
	onAccent: string;
	/** Hover and press tint of that fill; always moves away from `onAccent`. */
	press: string;
	/** Links, selected items and icons on a surface. */
	textAccent: string;
	/** Two soft lights on the page canvas, which the glass picks up. */
	glow: string;
	glowAlt: string;
	/** Strength of the accent wash behind selected items. */
	mutedAlpha: number;
};

const WHITE = hexToRgb("#ffffff");
const BLACK = hexToRgb("#000000");
const INK = hexToRgb("#1b1b21");
const TEXT_CONTRAST = 4.5;
const CONTROL_CONTRAST = 3;
/** White text is preferred unless it shifts the color this much further. */
const WHITE_TEXT_BIAS = 0.1;
const LIGHTNESS_STEP = 0.004;
/** Second glow: a neighbor on the color wheel, so the canvas is not flat. */
const GLOW_HUE_SHIFT = 45;
const MUTED_ALPHA: Record<ThemeSide, number> = { light: 0.12, dark: 0.2 };

/**
 * The nearest color of the same hue that passes `fits`, moving only lightness.
 * Black and white end the search, and one of them always passes.
 */
function nearestShade(
	color: Rgb,
	fits: (candidate: Rgb) => boolean,
): { rgb: Rgb; shift: number } | null {
	if (fits(color)) {
		return { rgb: color, shift: 0 };
	}
	const base = rgbToOklch(color);
	for (let shift = LIGHTNESS_STEP; shift <= 1; shift += LIGHTNESS_STEP) {
		for (const l of [base.l - shift, base.l + shift]) {
			const candidate = oklchToRgb({
				...base,
				l: Math.min(1, Math.max(0, l)),
			});
			if (fits(candidate)) {
				return { rgb: candidate, shift };
			}
		}
	}
	return null;
}

function glowColor(color: Rgb, side: ThemeSide, hueShift: number): string {
	const { lightness, maxChroma } = GLASS_SURFACES[side].glow;
	const { c, h } = rgbToOklch(color);
	return rgbToHex(
		oklchToRgb({
			l: lightness,
			c: Math.min(c, maxChroma),
			h: h + hueShift,
		}),
	);
}

/** Every tone the canvas, cards and glass can take under the given glows. */
export function canvasTones(
	side: ThemeSide,
	{ glow, glowAlt }: Pick<AccentShades, "glow" | "glowAlt">,
): Rgb[] {
	const surfaces = GLASS_SURFACES[side];
	const body = hexToRgb(surfaces.body);
	const canvas = [
		body,
		...[glow, glowAlt].map((color) =>
			mix(body, hexToRgb(color), surfaces.glow.alpha),
		),
	];
	return [
		hexToRgb(surfaces.solid),
		...canvas,
		...[surfaces.panel, surfaces.overlay, surfaces.card].flatMap((paint) =>
			canvas.map((tone) => mix(tone, hexToRgb(paint.color), paint.alpha)),
		),
	];
}

/** `canvasTones`, plus the sidebar over a title's backdrop photo. */
export function textTones(
	side: ThemeSide,
	glows: Pick<AccentShades, "glow" | "glowAlt">,
): Rgb[] {
	const { panel } = GLASS_SURFACES[side];
	return [
		...canvasTones(side, glows),
		...BACKDROP_PHOTO_RANGE.map((photo) =>
			mix(hexToRgb(photo), hexToRgb(panel.color), panel.alpha),
		),
	];
}

function deriveSide(color: Rgb, side: ThemeSide): AccentShades {
	const glow = glowColor(color, side, 0);
	const glowAlt = glowColor(color, side, GLOW_HUE_SHIFT);
	const tones = canvasTones(side, { glow, glowAlt });
	const mutedAlpha = MUTED_ALPHA[side];

	const fillFor = (text: Rgb) =>
		nearestShade(
			color,
			(candidate) =>
				contrast(text, candidate) >= TEXT_CONTRAST &&
				tones.every((tone) => contrast(candidate, tone) >= CONTROL_CONTRAST),
		);
	const withWhite = fillFor(WHITE);
	const withInk = fillFor(INK);
	const isWhite =
		withWhite != null &&
		(withInk == null || withWhite.shift <= withInk.shift + WHITE_TEXT_BIAS);
	const fill =
		(isWhite ? withWhite : withInk)?.rgb ?? (side === "light" ? BLACK : WHITE);

	const textBackgrounds = textTones(side, { glow, glowAlt });
	const text =
		nearestShade(fill, (candidate) =>
			textBackgrounds.every(
				(tone) =>
					contrast(candidate, tone) >= TEXT_CONTRAST &&
					contrast(candidate, mix(tone, fill, mutedAlpha)) >= TEXT_CONTRAST,
			),
		)?.rgb ?? (side === "light" ? BLACK : WHITE);

	return {
		accent: rgbToHex(fill),
		onAccent: rgbToHex(isWhite ? WHITE : INK),
		press: rgbToHex(isWhite ? BLACK : WHITE),
		textAccent: rgbToHex(text),
		glow,
		glowAlt,
		mutedAlpha,
	};
}

/** Fits any color to both modes, changing its lightness no more than needed. */
export function deriveAccent(color: string): Record<ThemeSide, AccentShades> {
	const rgb = hexToRgb(color);
	return { light: deriveSide(rgb, "light"), dark: deriveSide(rgb, "dark") };
}

/** Reads a stored or typed accent; `null` when it is not one. */
export function parseAccent(
	value: string | null | undefined,
): AccentChoice | null {
	const text = value?.trim().toLowerCase() ?? "";
	if (ACCENT_PRESETS.some((preset) => preset.id === text)) {
		return text;
	}
	const digits = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/.exec(text)?.[1];
	if (!digits) {
		return null;
	}
	return digits.length === 3
		? `#${[...digits].map((digit) => digit + digit).join("")}`
		: `#${digits}`;
}

export function accentColor(choice: AccentChoice): string {
	return ACCENT_PRESETS.find((preset) => preset.id === choice)?.color ?? choice;
}

const VARIABLES = {
	accent: "accent",
	"on-accent": "onAccent",
	press: "press",
	"text-accent": "textAccent",
	glow: "glow",
	"glow-alt": "glowAlt",
} as const satisfies Record<string, Exclude<keyof AccentShades, "mutedAlpha">>;

export type BrandVariable = keyof typeof VARIABLES;

/** What the page shows along its top edge: the first glow over the page color. */
export function pageTopColor(choice: AccentChoice, side: ThemeSide): string {
	const { body, glow } = GLASS_SURFACES[side];
	const shade = deriveAccent(accentColor(choice))[side].glow;
	return rgbToHex(mix(hexToRgb(body), hexToRgb(shade), glow.alpha));
}

/** The variables on <html> that the glass theme's accent tokens read. */
export function accentCssVariables(
	choice: AccentChoice,
): Record<string, string> {
	const shades = deriveAccent(accentColor(choice));
	return Object.fromEntries(
		(["light", "dark"] as const).flatMap((side) =>
			Object.entries(VARIABLES).map(([name, key]) => [
				`--brand-${name}-${side}`,
				shades[side][key],
			]),
		),
	);
}
