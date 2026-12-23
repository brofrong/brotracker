import { describe, expect, test } from "vitest";

import { countHeldSeasons } from "./held-seasons";

describe("countHeldSeasons", () => {
	test("counts finished regular seasons only", () => {
		const seasons = [1, 2, 3, 4, 0].map((number) => ({ number }));
		expect(
			countHeldSeasons(seasons, {
				status: "downloaded",
				seasons: {
					0: { status: "downloaded", episodes: null },
					1: { status: "downloaded", episodes: null },
					2: { status: "downloaded", episodes: { have: 5, total: 13 } },
					3: { status: "downloading", episodes: null },
				},
			}),
		).toEqual({ have: 1, total: 4 });
	});

	test("nothing held without a library entry", () => {
		expect(countHeldSeasons([{ number: 1 }], undefined)).toEqual({
			have: 0,
			total: 1,
		});
	});
});
