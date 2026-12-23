import { describe, expect, it } from "vitest";

import {
	backTarget,
	findSection,
	legacySectionPath,
} from "./settings-location";

const trackers = { to: "/settings/trackers" };
const profile = { to: "/settings/profile" };
const sections = [profile, trackers];

describe("findSection", () => {
	it("finds the section of a page and of the pages inside it", () => {
		expect(findSection(sections, "/settings/trackers")).toBe(trackers);
		expect(findSection(sections, "/settings/trackers/")).toBe(trackers);
		expect(findSection(sections, "/settings/trackers/rutor")).toBe(trackers);
	});

	it("does not match a path that only starts with the same letters", () => {
		expect(findSection(sections, "/settings/trackers-old")).toBeUndefined();
		expect(findSection(sections, "/settings")).toBeUndefined();
	});
});

describe("backTarget", () => {
	it("leads from a nested page to its section", () => {
		expect(backTarget(sections, "/settings/trackers/rutor")).toEqual({
			to: "/settings/trackers",
			section: trackers,
		});
	});

	it("leads from a section to the list", () => {
		const list = { to: "/settings", section: null };
		expect(backTarget(sections, "/settings/profile")).toEqual(list);
		expect(backTarget(sections, "/settings/profile/")).toEqual(list);
		expect(backTarget(sections, "/settings/unknown")).toEqual(list);
	});

	it("is absent on the list itself", () => {
		expect(backTarget(sections, "/settings")).toBeNull();
		expect(backTarget(sections, "/settings/")).toBeNull();
	});
});

describe("legacySectionPath", () => {
	it.each([
		["account", "/settings/profile"],
		["appearance", "/settings/appearance"],
		["rutracker", "/settings/trackers/rutracker"],
		["kinozal", "/settings/trackers/kinozal"],
		["rutor", "/settings/trackers/rutor"],
		["tmdb", "/settings/metadata"],
	])("opens %s at %s", (section, path) => {
		expect(legacySectionPath(section)).toBe(path);
	});

	it("ignores unknown sections", () => {
		expect(legacySectionPath("nope")).toBeNull();
		expect(legacySectionPath("toString")).toBeNull();
	});
});
