import { rgbToOklch } from "./color";
import { tmdbImageAt } from "./tmdb-image";

const BINS = 36;
const BIN_WIDTH = 360 / BINS;
/** Grays, blacks and whites have a hue only on paper. */
const MIN_CHROMA = 0.04;
const LIGHTNESS = { min: 0.18, max: 0.95 };
/** Share of colorful pixels below which a poster counts as black and white. */
const MIN_COLORFUL = 0.04;
/** Skin and firelight are on nearly every poster and say little about it. */
const WARM = { hue: 45, spread: 32, damping: 0.65 };
/** Above 1 a small bright detail starts to outweigh a large pale area. */
const VIVIDNESS = 1.4;

const distance = (a: number, b: number) => {
	const gap = Math.abs(a - b) % 360;
	return Math.min(gap, 360 - gap);
};

const warmth = (hue: number) =>
	1 - WARM.damping * Math.exp(-((distance(hue, WARM.hue) / WARM.spread) ** 2));

/**
 * The hue (OKLCH degrees) a poster is remembered by, from its RGBA pixels;
 * `null` for a black and white one.
 */
export function posterHue(pixels: ArrayLike<number>): number | null {
	const weights = Array.from({ length: BINS }, () => 0);
	let colorful = 0;
	for (let index = 0; index < pixels.length; index += 4) {
		const { l, c, h } = rgbToOklch([
			pixels[index] ?? 0,
			pixels[index + 1] ?? 0,
			pixels[index + 2] ?? 0,
		]);
		if (c < MIN_CHROMA || l < LIGHTNESS.min || l > LIGHTNESS.max) {
			continue;
		}
		colorful += 1;
		const bin = Math.floor(h / BIN_WIDTH) % BINS;
		weights[bin] = (weights[bin] ?? 0) + c ** VIVIDNESS * warmth(h);
	}
	if (colorful < (pixels.length / 4) * MIN_COLORFUL) {
		return null;
	}

	// Neighbors count too, or a color split between two bins loses to a lesser one.
	const at = (bin: number) => weights[(bin + BINS) % BINS] ?? 0;
	let best = 0;
	let bestScore = -1;
	for (let bin = 0; bin < BINS; bin += 1) {
		const score = at(bin - 1) + 2 * at(bin) + at(bin + 1);
		if (score > bestScore) {
			best = bin;
			bestScore = score;
		}
	}
	const total = at(best - 1) + at(best) + at(best + 1);
	const shift = total > 0 ? (at(best + 1) - at(best - 1)) / total : 0;
	return Math.round((best + 0.5 + shift) * BIN_WIDTH + 360) % 360;
}

const SAMPLE = { width: 40, height: 60 };
const STORAGE_KEY = "brotracker.poster-hues";
/** Far above what anyone browses in a week; older ones are measured again. */
const MAX_STORED = 1500;

let known: Map<string, number | null> | null = null;
const pending = new Map<string, Promise<number | null>>();

function hues(): Map<string, number | null> {
	if (!known) {
		try {
			known = new Map(
				JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]"),
			);
		} catch {
			known = new Map();
		}
	}
	return known;
}

let isSaveScheduled = false;

/** One write for a whole page of posters. */
function scheduleSave() {
	if (isSaveScheduled) {
		return;
	}
	isSaveScheduled = true;
	setTimeout(() => {
		isSaveScheduled = false;
		try {
			window.localStorage.setItem(
				STORAGE_KEY,
				JSON.stringify([...hues()].slice(-MAX_STORED)),
			);
		} catch {
			// Private mode or a full quota: the hues last until the page closes.
		}
	}, 1000);
}

/** The hue measured earlier; `undefined` when this poster is new. */
export function knownPosterHue(poster: string): number | null | undefined {
	return typeof window === "undefined" ? undefined : hues().get(poster);
}

async function measure(poster: string): Promise<number | null> {
	const image = new Image(SAMPLE.width, SAMPLE.height);
	image.crossOrigin = "anonymous";
	// The query keeps it apart from the same picture cached by a plain <img>,
	// which TMDB answers without the CORS header the canvas needs.
	image.src = `${tmdbImageAt(poster, "w92")}?hue`;
	await image.decode();
	const canvas = document.createElement("canvas");
	canvas.width = SAMPLE.width;
	canvas.height = SAMPLE.height;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) {
		return null;
	}
	context.drawImage(image, 0, 0, SAMPLE.width, SAMPLE.height);
	return posterHue(
		context.getImageData(0, 0, SAMPLE.width, SAMPLE.height).data,
	);
}

/** Measures a poster once and remembers it; `null` when it cannot be read. */
export function loadPosterHue(poster: string): Promise<number | null> {
	const stored = knownPosterHue(poster);
	if (stored !== undefined) {
		return Promise.resolve(stored);
	}
	const running =
		pending.get(poster) ??
		measure(poster)
			.then((hue) => {
				hues().set(poster, hue);
				scheduleSave();
				return hue;
			})
			// Not remembered: the next visit tries again.
			.catch(() => null)
			.finally(() => pending.delete(poster));
	pending.set(poster, running);
	return running;
}
