import {
	type AccentChoice,
	accentCssVariables,
	DEFAULT_ACCENT,
	parseAccent,
} from "./accent";

export const ACCENT_STORAGE_KEY = "accent";
/** The accent's ready CSS variables, so the first paint needs no color math. */
const ACCENT_CSS_STORAGE_KEY = "accent-css";

const VARIABLE_NAMES = Object.keys(accentCssVariables(DEFAULT_ACCENT));

export function readStoredAccent(): AccentChoice {
	try {
		return (
			parseAccent(window.localStorage.getItem(ACCENT_STORAGE_KEY)) ??
			DEFAULT_ACCENT
		);
	} catch {
		return DEFAULT_ACCENT;
	}
}

/**
 * Puts the accent on <html>, where the glass theme reads it, and refreshes the
 * copy the first paint uses. The default accent is the theme's own fallback.
 */
export function applyAccent(choice: AccentChoice): void {
	const { style } = document.documentElement;
	const isDefault = choice === DEFAULT_ACCENT;
	const variables = accentCssVariables(choice);
	for (const name of VARIABLE_NAMES) {
		if (isDefault) {
			style.removeProperty(name);
		} else {
			style.setProperty(name, variables[name]);
		}
	}
	try {
		if (isDefault) {
			window.localStorage.removeItem(ACCENT_CSS_STORAGE_KEY);
		} else {
			window.localStorage.setItem(
				ACCENT_CSS_STORAGE_KEY,
				JSON.stringify(variables),
			);
		}
	} catch {
		// Private mode: the accent lasts until the page closes.
	}
}

export function storeAccent(choice: AccentChoice): void {
	applyAccent(choice);
	try {
		window.localStorage.setItem(ACCENT_STORAGE_KEY, choice);
	} catch {
		// Same as above.
	}
}

/** Runs in <head> before the first paint. Skips anything but our hex values. */
export const accentFlashScript = `(function(){try{var v=JSON.parse(localStorage.getItem("${ACCENT_CSS_STORAGE_KEY}")||"{}");for(var k in v){if(/^--brand-[a-z-]+$/.test(k)&&/^#[0-9a-f]{6}$/.test(v[k])){document.documentElement.style.setProperty(k,v[k])}}}catch(e){}})();`;
