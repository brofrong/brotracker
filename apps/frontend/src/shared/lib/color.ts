/** sRGB channels, 0 to 255. */
export type Rgb = readonly [number, number, number];
/** Perceptual color: lightness 0 to 1, chroma, hue in degrees. */
export type Oklch = { l: number; c: number; h: number };

export function hexToRgb(hex: string): Rgb {
	return [1, 3, 5].map((start) =>
		Number.parseInt(hex.slice(start, start + 2), 16),
	) as unknown as Rgb;
}

export function rgbToHex(rgb: Rgb): string {
	return `#${rgb
		.map((channel) => Math.round(channel).toString(16).padStart(2, "0"))
		.join("")}`;
}

/** Paints `over` at `alpha` on top of `under`, as the browser composites it. */
export function mix(under: Rgb, over: Rgb, alpha: number): Rgb {
	return under.map(
		(channel, index) => channel * (1 - alpha) + over[index] * alpha,
	) as unknown as Rgb;
}

const toLinear = (value: number) =>
	value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const toGamma = (value: number) =>
	value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;

function luminance(rgb: Rgb): number {
	const [r, g, b] = rgb.map((channel) => toLinear(channel / 255));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
	const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
	return (high + 0.05) / (low + 0.05);
}

export function rgbToOklch(rgb: Rgb): Oklch {
	const [r, g, b] = rgb.map((channel) => toLinear(channel / 255));
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
	const bAxis = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
	return {
		l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		c: Math.hypot(a, bAxis),
		h: ((Math.atan2(bAxis, a) * 180) / Math.PI + 360) % 360,
	};
}

function oklchToLinear({ l, c, h }: Oklch): number[] {
	const angle = (h * Math.PI) / 180;
	const a = c * Math.cos(angle);
	const b = c * Math.sin(angle);
	const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
	return [
		4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
		-1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
		-0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
	];
}

const isDisplayable = (linear: number[]) =>
	linear.every((value) => value >= -0.0005 && value <= 1.0005);

/** Keeps lightness and hue, and gives up chroma until the color fits sRGB. */
export function oklchToRgb(color: Oklch): Rgb {
	let chroma = color.c;
	if (!isDisplayable(oklchToLinear(color))) {
		let low = 0;
		let high = color.c;
		for (let step = 0; step < 20; step++) {
			chroma = (low + high) / 2;
			if (isDisplayable(oklchToLinear({ ...color, c: chroma }))) {
				low = chroma;
			} else {
				high = chroma;
			}
		}
		chroma = low;
	}
	return oklchToLinear({ ...color, c: chroma }).map((value) =>
		Math.round(toGamma(Math.min(1, Math.max(0, value))) * 255),
	) as unknown as Rgb;
}
