import { describe, expect, it } from "vitest";

import { sortTorrents } from "./torrent-sort";

const torrent = (
	name: string,
	patch: Partial<Parameters<typeof sortTorrents>[0][number]> = {},
) => ({
	name,
	addedOn: 0,
	downloadSpeed: 0,
	uploadSpeed: 0,
	progress: 0,
	size: 0,
	...patch,
});
const names = (items: { name: string }[]) => items.map((item) => item.name);

describe("sortTorrents", () => {
	it("puts the newest first and leaves the source alone", () => {
		const source = [
			torrent("old", { addedOn: 1 }),
			torrent("new", { addedOn: 2 }),
		];
		expect(names(sortTorrents(source, "added", "ru-RU"))).toEqual([
			"new",
			"old",
		]);
		expect(names(source)).toEqual(["old", "new"]);
	});

	it("counts both directions as speed", () => {
		const items = [
			torrent("down", { downloadSpeed: 5 }),
			torrent("both", { downloadSpeed: 4, uploadSpeed: 4 }),
		];
		expect(names(sortTorrents(items, "speed", "ru-RU"))).toEqual([
			"both",
			"down",
		]);
	});

	it("sorts names by the locale and progress from the least finished", () => {
		const items = [
			torrent("Ёлки", { progress: 1 }),
			torrent("Жара", { progress: 0.2 }),
			torrent("Дюна", { progress: 0.5 }),
		];
		expect(names(sortTorrents(items, "name", "ru-RU"))).toEqual([
			"Дюна",
			"Ёлки",
			"Жара",
		]);
		expect(names(sortTorrents(items, "progress", "ru-RU"))).toEqual([
			"Жара",
			"Дюна",
			"Ёлки",
		]);
	});
});
