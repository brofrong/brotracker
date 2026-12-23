// @vitest-environment jsdom
// @vitest-environment-options { "runScripts": "dangerously" }
import { beforeEach, describe, expect, it } from "vitest";

import { accentCssVariables, DEFAULT_ACCENT } from "./accent";
import {
	ACCENT_STORAGE_KEY,
	accentFlashScript,
	applyAccent,
	readStoredAccent,
	storeAccent,
} from "./accent-storage";

const root = document.documentElement;
const accentOnPage = () => root.style.getPropertyValue("--brand-accent-light");
/** A reload: the inline style is gone and only the <head> script has run. */
function reload() {
	root.removeAttribute("style");
	const script = document.createElement("script");
	script.textContent = accentFlashScript;
	document.head.append(script);
	script.remove();
}

beforeEach(() => {
	localStorage.clear();
	root.removeAttribute("style");
});

describe("accent storage", () => {
	it("paints the stored accent before the app starts", () => {
		storeAccent("#0a7f5a");
		reload();
		expect(accentOnPage()).toBe(
			accentCssVariables("#0a7f5a")["--brand-accent-light"],
		);
		expect(readStoredAccent()).toBe("#0a7f5a");
	});

	it("leaves the theme's own accent in place for the default", () => {
		storeAccent("rose");
		storeAccent(DEFAULT_ACCENT);
		expect(accentOnPage()).toBe("");
		reload();
		expect(accentOnPage()).toBe("");
	});

	it("falls back to the default for a broken value", () => {
		localStorage.setItem(ACCENT_STORAGE_KEY, "url(x)");
		expect(readStoredAccent()).toBe(DEFAULT_ACCENT);
	});

	it("ignores a tampered first-paint copy", () => {
		localStorage.setItem(
			"accent-css",
			JSON.stringify({ color: "red", "--brand-accent-light": "url(x)" }),
		);
		reload();
		expect(root.getAttribute("style")).toBeNull();
		localStorage.setItem("accent-css", "{oops");
		expect(reload).not.toThrow();
	});

	it("refreshes a stale first-paint copy", () => {
		storeAccent("teal");
		localStorage.setItem(
			"accent-css",
			JSON.stringify({ "--brand-accent-light": "#123456" }),
		);
		applyAccent(readStoredAccent());
		reload();
		expect(accentOnPage()).toBe(
			accentCssVariables("teal")["--brand-accent-light"],
		);
	});
});
