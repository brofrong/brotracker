import { describe, expect, test } from "bun:test";

import {
	DEFAULT_DOWNLOADS_CONFIG,
	type DownloadsConfig,
	downloadsConfigSchema,
	findPresetForKind,
	presetForKind,
	presetPath,
	resolveManualOutputFolder,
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
				presets: [
					{
						id: "series",
						name: "Сериалы",
						relativePath,
						kind: "tv",
						subfolderTemplate: "",
					},
				],
			});
			expect(result.success).toBe(false);
		});
	}

	test("explains why", () => {
		const result = downloadsConfigSchema.safeParse({
			...DEFAULT_DOWNLOADS_CONFIG,
			presets: [
				{
					id: "series",
					name: "Сериалы",
					relativePath: ".",
					kind: "tv",
					subfolderTemplate: "",
				},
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
				presets: [
					{
						id: "series",
						name: "Сериалы",
						relativePath,
						kind: "tv",
						subfolderTemplate: "",
					},
				],
			});
			expect(result.success).toBe(true);
		}
	});
});

describe("findPresetForKind / seriesPathFor", () => {
	const filmsOnly: DownloadsConfig = {
		...DEFAULT_DOWNLOADS_CONFIG,
		presets: [
			{
				id: "films",
				name: "Фильмы",
				relativePath: "films",
				kind: "films",
				subfolderTemplate: "",
			},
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

describe("subfolderTemplate", () => {
	test("a stored config without it parses with an empty template", () => {
		const parsed = downloadsConfigSchema.parse({
			presets: [
				{ id: "films", name: "Films", relativePath: "films", kind: "films" },
			],
			limits: { downloadBps: null, uploadBps: null },
		});
		expect(parsed.presets[0]?.subfolderTemplate).toBe("");
	});
});

describe("resolveManualOutputFolder", () => {
	const films = DEFAULT_DOWNLOADS_CONFIG.presets[0]!;
	const multi = { name: "Dune.2021.2160p", isMultiFile: true };

	test("puts the torrent into the given subfolder of the preset", () => {
		expect(
			resolveManualOutputFolder("/downloads", films, "Dune (2021)", multi),
		).toBe("/downloads/films/Dune (2021)");
	});

	test("an empty subfolder keeps the default placement", () => {
		expect(resolveManualOutputFolder("/downloads", films, "", multi)).toBe(
			"/downloads/films/Dune.2021.2160p",
		);
	});

	test.each(["../x", "/abs", "a/../../b", "a/.."])(
		"rejects %s with a RangeError",
		(subfolder) => {
			expect(() =>
				resolveManualOutputFolder("/downloads", films, subfolder, multi),
			).toThrow(RangeError);
		},
	);

	test.each([".", "./", "./.", " . ", "???", "...", ":/*"])(
		"rejects %j, which names no folder below the preset",
		(subfolder) => {
			expect(() =>
				resolveManualOutputFolder("/downloads", films, subfolder, multi),
			).toThrow(RangeError);
		},
	);

	test("a whitespace-only subfolder counts as empty", () => {
		expect(resolveManualOutputFolder("/downloads", films, " \t ", multi)).toBe(
			"/downloads/films/Dune.2021.2160p",
		);
	});

	test.each([
		["  Dune (2021)  ", "Dune (2021)"],
		['Dune: Part <Two>? *"|\u0007', "Dune Part Two"],
		["Dune. . ", "Dune"],
		["Show / Season 1. ", "Show/Season 1"],
		["./Dune//", "Dune"],
	])("sanitizes %j", (subfolder, expected) => {
		expect(
			resolveManualOutputFolder("/downloads", films, subfolder, multi),
		).toBe(`/downloads/films/${expected}`);
	});

	test.each([" /abs", " ../x", "a\\..\\b"])(
		"still rejects %j after trimming",
		(subfolder) => {
			expect(() =>
				resolveManualOutputFolder("/downloads", films, subfolder, multi),
			).toThrow(RangeError);
		},
	);
});
