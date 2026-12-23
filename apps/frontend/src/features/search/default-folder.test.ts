import { describe, expect, it } from "vitest";

import { defaultFolderId } from "./default-folder";

const films = { id: "movies", kind: "films" as const };
const series = { id: "tv", kind: "tv" as const };
const other = { id: "downloads", kind: "other" as const };

describe("defaultFolderId", () => {
	it("offers the folder of the release's kind", () => {
		const folders = [films, series, other];
		expect(defaultFolderId(folders, "tv")).toBe("tv");
		expect(defaultFolderId(folders, "films")).toBe("movies");
		expect(defaultFolderId(folders, "games")).toBe("downloads");
	});

	it("leaves the choice to the user when no folder fits", () => {
		expect(defaultFolderId([films, series], "books")).toBeNull();
		expect(defaultFolderId([other], "films")).toBeNull();
	});
});
