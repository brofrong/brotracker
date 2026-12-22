import { describe, expect, test } from "vitest";

import {
	applyColumns,
	applyFilters,
	bucketOf,
	countBuckets,
	type FilterableTorrent,
	groupForSimpleView,
	loadColumns,
	matchesSearch,
	maxEta,
	normalizeColumns,
	saveColumns,
	type TorrentFilters,
	visibleSelection,
} from "./torrent-filters";

function torrent(patch: Partial<FilterableTorrent> = {}): FilterableTorrent {
	return {
		name: "Some.Movie",
		stateKind: "downloading",
		folderPresetId: null,
		tracker: null,
		...patch,
	};
}

const NO_FILTERS: TorrentFilters = {
	bucket: "all",
	search: "",
	presetId: null,
	tracker: null,
};

describe("bucketOf", () => {
	test.each([
		["downloading", "downloading"],
		["stalled", "downloading"],
		["metadata", "downloading"],
		["checking", "downloading"],
		["completed", "ready"],
		["seeding", "seeding"],
		["paused", "paused"],
		["error", "error"],
	] as const)("%s → %s", (stateKind, bucket) => {
		expect(bucketOf(torrent({ stateKind }))).toBe(bucket);
	});
});

describe("countBuckets", () => {
	test("counts every bucket and the total", () => {
		const list = [
			torrent({ stateKind: "downloading" }),
			torrent({ stateKind: "stalled" }),
			torrent({ stateKind: "completed" }),
			torrent({ stateKind: "paused" }),
		];
		expect(countBuckets(list)).toEqual({
			all: 4,
			downloading: 2,
			ready: 1,
			seeding: 0,
			paused: 1,
			error: 0,
		});
	});
});

describe("matchesSearch", () => {
	test("treats dots and underscores as spaces, ignoring case", () => {
		expect(
			matchesSearch(torrent({ name: "Padre.Pio.2022" }), "padre pio"),
		).toBe(true);
		expect(matchesSearch(torrent({ name: "Padre_Pio" }), "PADRE PIO")).toBe(
			true,
		);
		expect(matchesSearch(torrent({ name: "Padre Pio" }), "padre.pio")).toBe(
			true,
		);
	});

	test("an empty or blank query matches, a different one does not", () => {
		expect(matchesSearch(torrent(), "  ")).toBe(true);
		expect(matchesSearch(torrent(), "dune")).toBe(false);
	});
});

describe("applyFilters", () => {
	const manual = torrent({ name: "Manual", folderPresetId: "films" });
	const rutracker = torrent({
		name: "Ru",
		tracker: "rutracker",
		stateKind: "seeding",
		folderPresetId: "tv",
	});
	const kinozal = torrent({ name: "Kino", tracker: "kinozal" });
	const list = [manual, rutracker, kinozal];

	test("returns everything without filters", () => {
		expect(applyFilters(list, NO_FILTERS)).toEqual(list);
	});

	test('tracker "manual" matches torrents without a tracker', () => {
		expect(applyFilters(list, { ...NO_FILTERS, tracker: "manual" })).toEqual([
			manual,
		]);
		expect(applyFilters(list, { ...NO_FILTERS, tracker: "kinozal" })).toEqual([
			kinozal,
		]);
	});

	test("filters by bucket, preset and search together", () => {
		expect(applyFilters(list, { ...NO_FILTERS, bucket: "seeding" })).toEqual([
			rutracker,
		]);
		expect(applyFilters(list, { ...NO_FILTERS, presetId: "films" })).toEqual([
			manual,
		]);
		expect(
			applyFilters(list, { ...NO_FILTERS, presetId: "films", search: "ru" }),
		).toEqual([]);
	});
});

describe("maxEta", () => {
	test("is the longest known ETA", () => {
		expect(
			maxEta([{ etaSeconds: 60 }, { etaSeconds: null }, { etaSeconds: 3600 }]),
		).toBe(3600);
	});

	test("is null when nothing has an ETA", () => {
		expect(maxEta([])).toBeNull();
		expect(maxEta([{ etaSeconds: null }])).toBeNull();
	});
});

describe("groupForSimpleView", () => {
	const item = (stateKind: FilterableTorrent["stateKind"], addedOn = 0) => ({
		stateKind,
		addedOn,
	});

	test("puts completed and seeding together, newest first", () => {
		const older = item("completed", 1);
		const newer = item("seeding", 2);
		expect(groupForSimpleView([older, newer]).ready).toEqual([newer, older]);
	});

	test("keeps every torrent in exactly one group", () => {
		const torrents = [
			item("downloading"),
			item("stalled"),
			item("error"),
			item("seeding"),
			item("completed"),
			item("paused"),
		];
		const groups = Object.values(groupForSimpleView(torrents)).flat();
		expect(groups).toHaveLength(torrents.length);
		expect(new Set(groups)).toEqual(new Set(torrents));
	});

	test("shows everything paused", () => {
		const torrents = [item("paused"), item("paused")];
		expect(groupForSimpleView(torrents)).toEqual({
			downloading: [],
			error: [],
			ready: [],
			paused: torrents,
		});
	});
});

const ALL_COLUMNS = [
	"name",
	"state",
	"progress",
	"size",
	"downloadSpeed",
	"uploadSpeed",
	"eta",
	"addedOn",
	"savePath",
	"actions",
];
const COLUMNS_KEY = "brotracker.torrents.columns";

function memoryStorage(stored?: string) {
	const data = new Map<string, string>(
		stored === undefined ? [] : [[COLUMNS_KEY, stored]],
	);
	return {
		data,
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => void data.set(key, value),
	};
}

const throwingStorage = {
	getItem: (): string | null => {
		throw new Error("denied");
	},
	setItem: () => {
		throw new Error("quota");
	},
};

describe("loadColumns", () => {
	test("shows every column when nothing usable is stored", () => {
		expect(loadColumns(null)).toEqual(ALL_COLUMNS);
		expect(loadColumns(memoryStorage())).toEqual(ALL_COLUMNS);
		expect(loadColumns(memoryStorage("{broken"))).toEqual(ALL_COLUMNS);
		expect(loadColumns(memoryStorage('"size"'))).toEqual(ALL_COLUMNS);
		expect(loadColumns(throwingStorage)).toEqual(ALL_COLUMNS);
	});

	test("drops unknown ids and always includes name and progress", () => {
		const storage = memoryStorage(JSON.stringify(["eta", "bogus", 7, "size"]));
		expect(loadColumns(storage)).toEqual(["name", "progress", "size", "eta"]);
		expect(loadColumns(memoryStorage("[]"))).toEqual(["name", "progress"]);
	});
});

describe("saveColumns", () => {
	test("stores only the optional ids and round-trips", () => {
		const storage = memoryStorage();
		saveColumns(storage, ["name", "progress", "eta"]);
		expect(storage.data.get(COLUMNS_KEY)).toBe('["eta"]');
		expect(loadColumns(storage)).toEqual(["name", "progress", "eta"]);
	});

	test("swallows storage errors and a missing storage", () => {
		expect(() => saveColumns(throwingStorage, ["eta"])).not.toThrow();
		expect(() => saveColumns(null, ["eta"])).not.toThrow();
	});
});

describe("normalizeColumns", () => {
	test("puts ids in table order, drops unknown ones, keeps name and progress", () => {
		expect(normalizeColumns(["eta", "bogus", "size"])).toEqual([
			"name",
			"progress",
			"size",
			"eta",
		]);
	});
});

describe("applyColumns", () => {
	test("returns the new choice even when storage is missing or throws", () => {
		for (const storage of [null, throwingStorage]) {
			expect(applyColumns(storage, ["eta", "name", "progress"])).toEqual([
				"name",
				"progress",
				"eta",
			]);
		}
	});

	test("remembers the choice when storage works", () => {
		const storage = memoryStorage();
		applyColumns(storage, ["eta"]);
		expect(loadColumns(storage)).toEqual(["name", "progress", "eta"]);
	});
});

describe("visibleSelection", () => {
	test("leaves out selected torrents that search or chips hide", () => {
		expect(
			visibleSelection(new Set(["a", "b", "gone"]), [{ id: "b" }, { id: "c" }]),
		).toEqual(["b"]);
	});

	test("is empty when everything selected is hidden", () => {
		expect(visibleSelection(new Set(["a"]), [])).toEqual([]);
	});
});
