/**
 * The raw paints of the glass theme, shared by the theme file (which turns them
 * into tokens) and by the accent fitting (which measures contrast on them).
 *
 * `glass` paints are translucent: `alpha` is how much of the paint covers what
 * is behind it. The alphas of `panel` and `overlay` are the lowest that keep
 * secondary text readable (WCAG AA) over any backdrop, see surfaces.test.ts.
 */
export type ThemeSide = "light" | "dark";

export type GlassPaint = { color: string; alpha: number };

export type GlassSurfaces = {
	/** Opaque page color under the glows. */
	body: string;
	/** Opaque stand-in for glass where nothing may show through. */
	solid: string;
	textPrimary: string;
	textSecondary: string;
	/** Sidebar and top bar: over the canvas or a title's backdrop photo. */
	panel: GlassPaint;
	/** Dialogs, menus and popovers: over any page content. */
	overlay: GlassPaint;
	/** Cards: over the canvas only, so they need no blur. */
	card: GlassPaint;
	/** OKLCH lightness and chroma cap of the accent glows on the canvas. */
	glow: { lightness: number; maxChroma: number; alpha: number };
};

export const GLASS_SURFACES: Record<ThemeSide, GlassSurfaces> = {
	light: {
		body: "#f0f0f7",
		solid: "#ffffff",
		textPrimary: "#25252a",
		textSecondary: "#515157",
		panel: { color: "#ffffff", alpha: 0.78 },
		overlay: { color: "#ffffff", alpha: 0.8 },
		card: { color: "#ffffff", alpha: 0.62 },
		glow: { lightness: 0.86, maxChroma: 0.09, alpha: 0.75 },
	},
	dark: {
		body: "#0d0d14",
		solid: "#1f1f27",
		textPrimary: "#f0f0f9",
		textSecondary: "#bdbdc6",
		panel: { color: "#16161d", alpha: 0.72 },
		overlay: { color: "#1f1f27", alpha: 0.8 },
		card: { color: "#ffffff", alpha: 0.055 },
		glow: { lightness: 0.25, maxChroma: 0.08, alpha: 0.75 },
	},
};

/**
 * The darkest and lightest a title's backdrop photo gets behind the sidebar: it
 * is halved in brightness, then covered by `--color-overlay`.
 */
export const BACKDROP_PHOTO_RANGE = ["#000000", "#808080"] as const;
