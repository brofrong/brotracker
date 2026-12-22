import { describe, expect, test } from "vitest";

import { loadView, saveView } from "./view-preference";

function memoryStorage(initial: Record<string, string> = {}) {
	const data = new Map(Object.entries(initial));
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

describe("loadView", () => {
	test("defaults to detailed with nothing stored or no storage", () => {
		expect(loadView(memoryStorage())).toBe("detailed");
		expect(loadView(null)).toBe("detailed");
	});

	test("reads the stored view under brotracker.torrents.view", () => {
		const storage = memoryStorage({ "brotracker.torrents.view": "simple" });
		expect(loadView(storage)).toBe("simple");
	});

	test("falls back to detailed for an unknown value", () => {
		const storage = memoryStorage({ "brotracker.torrents.view": "grid" });
		expect(loadView(storage)).toBe("detailed");
	});

	test("falls back to detailed when storage throws", () => {
		expect(loadView(throwingStorage)).toBe("detailed");
	});
});

describe("saveView", () => {
	test("round-trips through loadView", () => {
		const storage = memoryStorage();
		saveView(storage, "simple");
		expect(storage.data.get("brotracker.torrents.view")).toBe("simple");
		expect(loadView(storage)).toBe("simple");
	});

	test("swallows storage errors and a missing storage", () => {
		expect(() => saveView(throwingStorage, "simple")).not.toThrow();
		expect(() => saveView(null, "simple")).not.toThrow();
	});
});
