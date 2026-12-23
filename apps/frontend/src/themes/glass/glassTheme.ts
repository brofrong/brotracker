/**
 * Glass: the Stone theme with frosted surfaces and a user-picked accent.
 *
 * The accent arrives at runtime as `--brand-*` variables on <html> (see
 * shared/lib/accent.ts); the fallbacks below are the default preset. Fills keep
 * their opaque tokens, because sticky table cells and inputs paint with them:
 * only the surfaces in `components` turn to glass.
 *
 * After an edit run `bun run theme` and commit the built files.
 */
import { defineTheme } from "@astryxdesign/core/theme";
import { stoneTheme } from "@astryxdesign/theme-stone/built";

import {
	accentColor,
	accentCssVariables,
	type BrandVariable,
	DEFAULT_ACCENT,
	deriveAccent,
} from "../../shared/lib/accent";
import { GLASS_SURFACES, type GlassPaint } from "./surfaces";

const { light, dark } = GLASS_SURFACES;
const defaultBrand = accentCssVariables(DEFAULT_ACCENT);
const defaultShades = deriveAccent(accentColor(DEFAULT_ACCENT));

const brand = (name: BrandVariable): [string, string] => [
	`var(--brand-${name}-light, ${defaultBrand[`--brand-${name}-light`]})`,
	`var(--brand-${name}-dark, ${defaultBrand[`--brand-${name}-dark`]})`,
];
const fade = (color: string, alpha: number) =>
	`color-mix(in srgb, ${color} ${alpha * 100}%, transparent)`;
const paint = ({ color, alpha }: GlassPaint) => fade(color, alpha);
const lightDark = (inLight: string, inDark: string) =>
	`light-dark(${inLight}, ${inDark})`;

const [accentLight, accentDark] = brand("accent");
const [glowLight, glowDark] = brand("glow");
const [glowAltLight, glowAltDark] = brand("glow-alt");
const [pressLight, pressDark] = brand("press");

// Safari before 18 reads only the prefixed property, and no variables in it.
const BLUR_VALUE = "blur(24px) saturate(1.6)";
const BLUR = {
	WebkitBackdropFilter: BLUR_VALUE,
	backdropFilter: "var(--glass-blur)",
} as const;
/** A frosted surface that floats over other content. */
const FROSTED = {
	...BLUR,
	borderWidth: "1px",
	borderStyle: "solid",
	borderColor: "var(--glass-edge)",
	boxShadow: "var(--glass-shine), var(--shadow-high)",
} as const;
const OVERLAY = {
	...FROSTED,
	backgroundColor: "var(--glass-overlay)",
} as const;

/** Control heights a finger can hit; the default ones are for a mouse. */
const TOUCH_SIZES = {
	"--size-element-sm": "36px",
	"--size-element-md": "44px",
	"--size-element-lg": "48px",
} as const;
/** A disclosure row is only as tall as its text; a finger needs more. */
const TOUCH_COMPONENTS = {
	"collapsible-trigger": {
		base: { minHeight: "var(--size-element-md)" },
	},
} as const;

export const colorModes = ["light", "dark"] as const;

export const glassTheme = defineTheme({
	name: "glass",
	extends: stoneTheme,

	tokens: {
		"--color-background-body": [light.body, dark.body],
		"--color-text-secondary": [light.textSecondary, dark.textSecondary],

		"--color-accent": [accentLight, accentDark],
		"--color-on-accent": brand("on-accent"),
		"--color-text-accent": brand("text-accent"),
		"--color-icon-accent": brand("text-accent"),
		"--color-accent-muted": [
			fade(accentLight, defaultShades.light.mutedAlpha),
			fade(accentDark, defaultShades.dark.mutedAlpha),
		],

		"--color-border": [fade("#25252a", 0.12), fade("#f0f0f9", 0.12)],
		"--color-overlay": [fade("#25252a", 0.32), fade("#08080d", 0.6)],

		"--radius-container": "1rem",
		"--shadow-low": `0 1px 2px ${lightDark("#25252a0a", "#00000040")}, 0 4px 16px ${lightDark("#25252a0f", "#00000033")}`,
		"--shadow-med": `0 2px 6px ${lightDark("#25252a0d", "#0000004d")}, 0 8px 24px ${lightDark("#25252a1a", "#00000059")}`,
		"--shadow-high": `0 4px 12px ${lightDark("#25252a14", "#00000059")}, 0 20px 48px ${lightDark("#25252a29", "#00000080")}`,
	},

	localTokens: {
		"--glass-panel": lightDark(paint(light.panel), paint(dark.panel)),
		"--glass-overlay": lightDark(paint(light.overlay), paint(dark.overlay)),
		"--glass-card": lightDark(paint(light.card), paint(dark.card)),
		"--glass-blur": BLUR_VALUE,
		/** Hairline around glass, and the lit upper rim inside it. */
		"--glass-edge": lightDark("#ffffffb3", "#ffffff1a"),
		"--glass-shine": `inset 0 1px 0 ${lightDark("#ffffffcc", "#ffffff14")}, 0 0 0 1px ${lightDark("#25252a0f", "#00000066")}`,
		/** The canvas along the top edge, for the bars Safari draws around a page. */
		"--glass-page-top": lightDark(
			`color-mix(in srgb, ${glowLight} ${light.glow.alpha * 100}%, ${light.body})`,
			`color-mix(in srgb, ${glowDark} ${dark.glow.alpha * 100}%, ${dark.body})`,
		),
		/** The lit page canvas the glass sits on. */
		"--glass-canvas": [
			`radial-gradient(70rem 52rem at 0% 0%, ${lightDark(fade(glowLight, light.glow.alpha), fade(glowDark, dark.glow.alpha))}, transparent)`,
			`radial-gradient(64rem 56rem at 100% 100%, ${lightDark(fade(glowAltLight, light.glow.alpha), fade(glowAltDark, dark.glow.alpha))}, transparent)`,
		].join(", "),
	},

	// A title's backdrop photo puts its page in the dark media context, where
	// the accent would turn white. It is fitted to dark surfaces, so it stays.
	onDark: { tokens: { "--color-accent": accentDark } },
	onLight: { tokens: { "--color-accent": accentLight } },

	adaptations: {
		rules: [
			{
				when: { pointer: "coarse" },
				value: { tokens: TOUCH_SIZES, components: TOUCH_COMPONENTS },
			},
			{
				when: { width: { below: "md" } },
				value: {
					tokens: TOUCH_SIZES,
					components: TOUCH_COMPONENTS,
					// A phone's GPU pays for the blur radius on every frame.
					localTokens: { "--glass-blur": "blur(12px) saturate(1.4)" },
				},
			},
		],
	},

	components: {
		// The canvas is painted once on <body> (styles.css), so the login page and
		// the session check share it. The shell stays clear above it.
		"app-shell": {
			"variant:section": { backgroundColor: "transparent" },
		},
		// A page's default Section would lay an opaque band over the canvas.
		section: {
			"variant:section": { backgroundColor: "transparent" },
		},
		"app-shell-sidenav": {
			base: {
				...FROSTED,
				backgroundColor: "var(--glass-panel)",
				borderRadius: "var(--radius-container)",
				margin: "var(--spacing-2)",
				marginInlineEnd: "0",
				boxShadow: "var(--glass-shine), var(--shadow-med)",
			},
		},
		"side-nav": {
			base: { backgroundColor: "transparent" },
		},
		"side-nav-item": {
			selected: {
				backgroundColor: "var(--color-accent-muted)",
				color: "var(--color-text-accent)",
				"--color-icon-primary": "var(--color-text-accent)",
				"--color-icon-secondary": "var(--color-text-accent)",
			},
		},
		"app-shell-header": {
			base: {
				backgroundColor: "var(--glass-panel)",
				...BLUR,
			},
		},
		"mobile-nav-drawer": {
			base: {
				backgroundColor: "var(--glass-overlay)",
				...BLUR,
			},
		},

		// No blur on cards: a page can hold hundreds of them, and the canvas behind
		// is already soft. Blurring it would cost a layer each and change nothing.
		card: {
			"variant:default": {
				backgroundColor: "var(--glass-card)",
				borderColor: "var(--color-border)",
			},
			// Sits inside another card: a second sheet of glass, not a gray block.
			"variant:muted": { backgroundColor: "var(--glass-card)" },
		},

		dialog: {
			base: OVERLAY,
			"variant:fullscreen": { borderWidth: "0" },
		},
		drawer: { base: OVERLAY },
		// The sheet's scrolling body paints an opaque surface over the whole sheet,
		// so a blur here would only cost frames while it slides and scrolls.
		"bottom-sheet": {
			base: {
				borderColor: "var(--glass-edge)",
				boxShadow: "var(--shadow-high)",
			},
		},
		popover: { base: OVERLAY },
		"hover-card": { base: OVERLAY },
		"context-menu": { base: OVERLAY },

		// Stone paints it a fixed blue; progress follows the chosen accent.
		"progress-bar-fill": {
			"variant:accent": { backgroundColor: "var(--color-accent)" },
		},
		"progress-bar-mark": {
			"placement:fill+variant:accent": {
				backgroundColor: "var(--color-on-accent)",
			},
		},

		// Fades into the poster: a flat strip would cut the picture with a hard edge.
		"overlay-scrim": {
			"position:bottom": {
				backgroundColor: "transparent",
				backgroundImage: `linear-gradient(to top, ${fade("#08080d", 0.88)}, ${fade("#08080d", 0.62)} 45%, transparent)`,
				paddingTop: "var(--spacing-8)",
			},
		},

		button: {
			// The tint moves away from the label color, so contrast only grows.
			"variant:primary": {
				"--color-overlay-hover": lightDark(
					fade(pressLight, 0.1),
					fade(pressDark, 0.1),
				),
				"--color-overlay-pressed": lightDark(
					fade(pressLight, 0.2),
					fade(pressDark, 0.2),
				),
			},
		},
	},
});
