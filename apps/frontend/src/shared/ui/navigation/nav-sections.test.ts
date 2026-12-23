import { describe, expect, it } from "vitest";

import {
	BAR_SECTIONS,
	isInSection,
	MORE_SECTIONS,
	NAV_SECTIONS,
} from "./nav-sections";

describe("isInSection", () => {
	it("covers the pages below a section", () => {
		expect(isInSection({ href: "/title" }, "/title")).toBe(true);
		expect(isInSection({ href: "/title" }, "/title/tmdb:films:1")).toBe(true);
		expect(isInSection({ href: "/settings" }, "/settings/workers/x")).toBe(
			true,
		);
	});

	it("does not match a path that only starts alike", () => {
		expect(isInSection({ href: "/title" }, "/titles")).toBe(false);
	});

	it("keeps Home to itself", () => {
		expect(isInSection({ href: "/" }, "/")).toBe(true);
		expect(isInSection({ href: "/" }, "/torrents")).toBe(false);
	});
});

describe("bottom bar", () => {
	it("reaches every section, from the bar or from More", () => {
		expect([...BAR_SECTIONS, ...MORE_SECTIONS]).toHaveLength(
			NAV_SECTIONS.length,
		);
	});
});
