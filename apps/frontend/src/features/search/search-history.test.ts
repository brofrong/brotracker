import { describe, expect, it } from "vitest";

import {
	forgetQuery,
	loadQueries,
	loadTitles,
	rememberQuery,
	rememberTitle,
} from "./search-history";

function memoryStorage(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	return {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => void values.set(key, value),
	};
}

const title = (titleId: string) => ({
	titleId,
	name: "Дюна",
	poster: null,
	year: 2021,
	kind: "films" as const,
	rating: 7.8,
});

describe("search history", () => {
	it("keeps the latest query first, once per mode", () => {
		const storage = memoryStorage();
		rememberQuery(storage, { query: "Дюна", mode: "titles" });
		rememberQuery(storage, { query: "photoshop", mode: "any" });
		rememberQuery(storage, { query: "дюна", mode: "any" });
		rememberQuery(storage, { query: "дюна", mode: "titles" });

		expect(loadQueries(storage)).toEqual([
			{ query: "дюна", mode: "titles" },
			{ query: "дюна", mode: "any" },
			{ query: "photoshop", mode: "any" },
		]);

		forgetQuery(storage, { query: "дюна", mode: "any" });
		expect(loadQueries(storage).map((one) => one.query)).toEqual([
			"дюна",
			"photoshop",
		]);
	});

	it("doesn't grow without end", () => {
		const storage = memoryStorage();
		for (let i = 0; i < 30; i++) {
			rememberQuery(storage, { query: `q${i}`, mode: "any" });
			rememberTitle(storage, title(`tmdb:movie:${i}`));
		}
		expect(loadQueries(storage)).toHaveLength(10);
		expect(loadQueries(storage)[0]?.query).toBe("q29");
		expect(loadTitles(storage)).toHaveLength(12);
	});

	it("survives broken and blocked storage", () => {
		const broken = memoryStorage({
			"brotracker.search.queries": "{oops",
			"brotracker.search.titles": '[{"titleId":1}]',
		});
		expect(loadQueries(broken)).toEqual([]);
		expect(loadTitles(broken)).toEqual([]);

		const blocked = {
			getItem: () => {
				throw new Error("denied");
			},
			setItem: () => {
				throw new Error("denied");
			},
		};
		expect(() => rememberTitle(blocked, title("tmdb:movie:1"))).not.toThrow();
		expect(loadQueries(blocked)).toEqual([]);
	});
});
