import { describe, expect, test } from "vitest";

import {
	byteTicks,
	fillDays,
	formatByteTick,
	gapRuns,
	heatLevel,
	isIsolated,
} from "./chart-data";

const GB = 1024 ** 3;

describe("gapRuns", () => {
	const run = (values: (number | null)[]) =>
		gapRuns(
			values.map((value, index) => ({ key: `d${index}`, value })),
			(item) => item.key,
			(item) => item.value !== null,
		);

	test("joins neighbouring gaps and keeps zeros as records", () => {
		expect(run([null, 1, null, null, 0, null])).toEqual([
			{ from: "d0", to: "d0" },
			{ from: "d2", to: "d3" },
			{ from: "d5", to: "d5" },
		]);
		expect(run([0, 0])).toEqual([]);
	});
});

describe("fillDays", () => {
	test("restores missing days as nulls", () => {
		expect(
			fillDays([
				{ date: "2026-12-30", freeBytes: 5 },
				{ date: "2027-01-01", freeBytes: 3 },
			]),
		).toEqual([
			{ date: "2026-12-30", freeBytes: 5 },
			{ date: "2026-12-31", freeBytes: null },
			{ date: "2027-01-01", freeBytes: 3 },
		]);
		expect(fillDays([])).toEqual([]);
	});
});

test("isIsolated finds points without neighbours", () => {
	const values = [1, null, 2, 3, null];
	expect(values.map((_, index) => isIsolated(values, index))).toEqual([
		true,
		false,
		false,
		false,
		false,
	]);
});

test("heatLevel keeps idle apart from barely active", () => {
	expect([0, 1, 20, 21, 100].map((value) => heatLevel(value, 100))).toEqual([
		0, 1, 1, 2, 5,
	]);
	expect(heatLevel(0, 0)).toBe(0);
});

describe("byte axis", () => {
	test("ticks land on round units and cover the maximum", () => {
		const labels = (max: number) =>
			byteTicks(max).map((tick) => formatByteTick(tick, max));
		expect(labels(47 * GB)).toEqual(["0", "20 GB", "40 GB", "60 GB"]);
		expect(labels(1.5 * 1024 ** 2)).toEqual(["0", "0.5 MB", "1 MB", "1.5 MB"]);
		expect(byteTicks(0)).toEqual([0]);
	});

	test("labels drop the sign", () => {
		expect(formatByteTick(-20 * GB)).toBe("20 GB");
	});
});
