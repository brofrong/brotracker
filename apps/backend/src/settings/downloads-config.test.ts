import { describe, expect, test } from "bun:test";

import {
	DEFAULT_DOWNLOADS_CONFIG,
	type DownloadsConfig,
	downloadsConfigSchema,
	findPresetForKind,
	presetForKind,
	presetPath,
	resolveOutputFolder,
	seriesPathFor,
} from "./downloads-config";

describe("downloadsConfigSchema", () => {
	test("default config parses", () => {
		expect(downloadsConfigSchema.parse(DEFAULT_DOWNLOADS_CONFIG)).toEqual(
			DEFAULT_DOWNLOADS_CONFIG,
		);
	});

	test("rejects a relativePath with a '..' segment", () => {
		const result = downloadsConfigSchema.safeParse({
			...DEFAULT_DOWNLOADS_CONFIG,
			presets: [
				{
					id: "bad",
					name: "Bad",
					relativePath: "../etc",
					kind: "other",
				},
			],
		});
		expect(result.success).toBe(false);
	});

	test("rejects an absolute relativePath", () => {
		const result = downloadsConfigSchema.safeParse({
			...DEFAULT_DOWNLOADS_CONFIG,
			presets: [
				{
					id: "bad",
					name: "Bad",
					relativePath: "/abs",
					kind: "other",
				},
			],
		});
		expect(result.success).toBe(false);
	});

	test("rejects an empty relativePath", () => {
		const result = downloadsConfigSchema.safeParse({
			...DEFAULT_DOWNLOADS_CONFIG,
			presets: [
				{
					id: "bad",
					name: "Bad",
					relativePath: "   ",
					kind: "other",
				},
			],
		});
		expect(result.success).toBe(false);
	});
});

describe("downloadsConfigSchema: presets pointing at the downloads folder itself", () => {
	for (const relativePath of [".", "./", "./.", ".\\", "a/../.", "  .  "]) {
		test(`rejects relativePath ${JSON.stringify(relativePath)}`, () => {
			const result = downloadsConfigSchema.safeParse({
				...DEFAULT_DOWNLOADS_CONFIG,
				presets: [{ id: "series", name: "Сериалы", relativePath, kind: "tv" }],
			});
			expect(result.success).toBe(false);
		});
	}

	test("explains why", () => {
		const result = downloadsConfigSchema.safeParse({
			...DEFAULT_DOWNLOADS_CONFIG,
			presets: [
				{ id: "series", name: "Сериалы", relativePath: ".", kind: "tv" },
			],
		});
		expect(result.error?.issues[0]?.message).toContain(
			"not the downloads folder itself",
		);
	});

	test("still accepts nested and dotted subfolders", () => {
		for (const relativePath of ["media/tv", "./tv", ".hidden", "tv/"]) {
			const result = downloadsConfigSchema.safeParse({
				...DEFAULT_DOWNLOADS_CONFIG,
				presets: [{ id: "series", name: "Сериалы", relativePath, kind: "tv" }],
			});
			expect(result.success).toBe(true);
		}
	});
});

describe("findPresetForKind / seriesPathFor", () => {
	const filmsOnly: DownloadsConfig = {
		...DEFAULT_DOWNLOADS_CONFIG,
		presets: [
			{ id: "films", name: "Фильмы", relativePath: "films", kind: "films" },
		],
	};

	test("returns the preset of exactly that kind", () => {
		expect(findPresetForKind(DEFAULT_DOWNLOADS_CONFIG, "tv")?.id).toBe(
			"series",
		);
	});

	test("returns null instead of falling back to another kind", () => {
		expect(findPresetForKind(filmsOnly, "tv")).toBeNull();
		expect(findPresetForKind(DEFAULT_DOWNLOADS_CONFIG, "other")).toBeNull();
	});

	test("seriesPathFor is the tv preset's path, or null without one", () => {
		expect(seriesPathFor("/downloads", DEFAULT_DOWNLOADS_CONFIG)).toBe(
			"/downloads/series",
		);
		expect(seriesPathFor("/downloads", filmsOnly)).toBeNull();
	});
});

describe("presetForKind", () => {
	test("returns the first preset of that kind", () => {
		expect(presetForKind(DEFAULT_DOWNLOADS_CONFIG, "tv").id).toBe("series");
		expect(presetForKind(DEFAULT_DOWNLOADS_CONFIG, "films").id).toBe("films");
	});

	test("add placement only: falls back to the first preset when no preset of that kind exists", () => {
		expect(presetForKind(DEFAULT_DOWNLOADS_CONFIG, "other").id).toBe("films");
	});
});

describe("presetPath", () => {
	test("joins root and relativePath", () => {
		const films = presetForKind(DEFAULT_DOWNLOADS_CONFIG, "films");
		expect(presetPath("/downloads", films)).toBe("/downloads/films");
	});
});

describe("resolveOutputFolder", () => {
	const films = presetForKind(DEFAULT_DOWNLOADS_CONFIG, "films");

	test("multi-file torrent gets a sanitized subfolder", () => {
		expect(
			resolveOutputFolder("/downloads", films, {
				name: "Dune: Part Two",
				isMultiFile: true,
			}),
		).toBe("/downloads/films/Dune_ Part Two");
	});

	test("single-file torrent lands directly in the preset folder", () => {
		expect(
			resolveOutputFolder("/downloads", films, {
				name: "Dune: Part Two",
				isMultiFile: false,
			}),
		).toBe("/downloads/films");
	});

	test("sanitizes slashes, backslashes and control characters", () => {
		expect(
			resolveOutputFolder("/downloads", films, {
				name: "a/b\\c:d",
				isMultiFile: true,
			}),
		).toBe("/downloads/films/a_b_c_d");
	});

	test("a bare '..' name stays inside root (one level up from the preset dir)", () => {
		expect(
			resolveOutputFolder("/downloads", films, {
				name: "..",
				isMultiFile: true,
			}),
		).toBe("/downloads");
	});
});
