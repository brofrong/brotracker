import { describe, expect, it } from "vitest";

import { type ReleaseKind, releaseKind } from "./release-kind";

const kindOf = (title: string, overrides = {}) =>
	releaseKind({
		torrentId: "rutor:1",
		forumId: "0",
		category: "0",
		title,
		...overrides,
	});

describe("releaseKind", () => {
	it("believes the tracker's category first", () => {
		expect(kindOf("Ведьмак", { forumId: "4" })).toBe("tv");
		expect(kindOf("Ведьмак", { forumId: "1" })).toBe("films");
		expect(kindOf("Что-то", { torrentId: "kinozal:1", forumId: "23" })).toBe(
			"games",
		);
	});

	// Real RuTor titles; its "any" category tells nothing about a release.
	const titles: [string, ReleaseKind][] = [
		[
			"Minecraft: Bedrock Edition [v 1.21.130] (2017) PC | RePack от FitGirl",
			"games",
		],
		["Minecraft [4.50] [Cobra ODE] (2013) PS3 | RePack", "games"],
		["Монти Пайтон и Поиски Святого Грааля (1996) PC | RePack", "games"],
		["Ведьмак 3 [v 1.31 + DLCs] (2015) PC | RePack от R.G. Механики", "games"],
		[
			"Minecraft в кино / A Minecraft Movie (2025) BDRip 1080p от MegaPeer | D",
			"films",
		],
		["Ведьмак / The Witcher [S04] (2025) WEB-DL 1080p от Scarabey", "tv"],
		["Metallica - Quebec Magnetic (2012) DVDRip от FreeBTT", "films"],
		[
			"Adobe Photoshop 2025 26.11.0.18 (2025) PC | RePack by KpoJIuK",
			"software",
		],
		["Adobe Photoshop Lightroom Classic 2026 [x64] (2026) PC", "software"],
		[
			"SamDrivers 19.11 - Сборник драйверов для Windows (2019)  РС | ISO",
			"software",
		],
		["Windows 10 Debloater 3.0.5 (2026) PC | Portable", "software"],
		["Metallica - 72 Seasons [24-bit Hi-Res] (2023) FLAC", "audio"],
		[
			"Стругацкие - Трудно быть богом [чит. Александр Клюквин] (2024) МР3",
			"audio",
		],
		["Коллекция Аудиокниг. Часть 1 [250 книг] (1996-2017) M4B", "audio"],
		[
			"Стругацкие - Собрание сочинений [12-ть томов] (2003) FB2, EPUB, MOBI",
			"books",
		],
		["Петр Левашов - Python с нуля (2024) PDF", "books"],
		["Коллекция обоев", "other"],
	];
	it.each(titles)("%s → %s", (title, kind) => {
		expect(kindOf(title)).toBe(kind);
	});

	it("falls back to the forum name on RuTracker", () => {
		const forum = (category: string) =>
			kindOf("Без подсказок", {
				torrentId: "rutracker:1",
				forumId: "999999",
				category,
			});
		expect(forum("Игры для Windows")).toBe("games");
		expect(forum("Рок-музыка (lossless)")).toBe("audio");
		expect(forum("Компьютерные книги")).toBe("books");
		expect(forum("Разное")).toBe("other");
	});
});
