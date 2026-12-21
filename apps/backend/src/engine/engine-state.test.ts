import { describe, expect, test } from "bun:test";

import { deriveStateKind, mibpsToBytes, STATE_LABELS } from "./engine-state";
import type { EngineStateKind } from "./engine.types";
import type { RqbitStats } from "./rqbit.types";

function statsFixture(overrides: Partial<RqbitStats> = {}): RqbitStats {
	return {
		state: "live",
		file_progress: [],
		error: null,
		progress_bytes: 0,
		uploaded_bytes: 0,
		total_bytes: 0,
		finished: false,
		live: {
			download_speed: { mbps: 0 },
			upload_speed: { mbps: 0 },
		},
		...overrides,
	};
}

describe("deriveStateKind", () => {
	const now = 1_000_000;

	const cases: Array<{
		name: string;
		stats: RqbitStats | undefined;
		zeroSince: number | null;
		expected: EngineStateKind;
	}> = [
		{
			name: "no stats",
			stats: undefined,
			zeroSince: null,
			expected: "metadata",
		},
		{
			name: "error state",
			stats: statsFixture({ state: "error" }),
			zeroSince: null,
			expected: "error",
		},
		{
			name: "non-null error field with otherwise live state",
			stats: statsFixture({ state: "live", error: "disk full" }),
			zeroSince: null,
			expected: "error",
		},
		{
			name: "initializing",
			stats: statsFixture({ state: "initializing" }),
			zeroSince: null,
			expected: "checking",
		},
		{
			name: "paused, not finished",
			stats: statsFixture({ state: "paused", finished: false }),
			zeroSince: null,
			expected: "paused",
		},
		{
			name: "paused, finished",
			stats: statsFixture({ state: "paused", finished: true }),
			zeroSince: null,
			expected: "completed",
		},
		{
			name: "live, finished",
			stats: statsFixture({ state: "live", finished: true }),
			zeroSince: null,
			expected: "seeding",
		},
		{
			name: "live, not finished, no zeroSince",
			stats: statsFixture({ state: "live", finished: false }),
			zeroSince: null,
			expected: "downloading",
		},
		{
			name: "live, not finished, zeroSince just under 30s",
			stats: statsFixture({ state: "live", finished: false }),
			zeroSince: now - 29_999,
			expected: "downloading",
		},
		{
			name: "live, not finished, zeroSince at exactly 30s",
			stats: statsFixture({ state: "live", finished: false }),
			zeroSince: now - 30_000,
			expected: "stalled",
		},
	];

	for (const { name, stats, zeroSince, expected } of cases) {
		test(name, () => {
			expect(deriveStateKind(stats, zeroSince, now)).toBe(expected);
		});
	}
});

describe("mibpsToBytes", () => {
	test("converts MiB/s to bytes/s, rounded", () => {
		expect(mibpsToBytes(1.5)).toBe(1_572_864);
	});

	test("rounds to the nearest integer", () => {
		expect(mibpsToBytes(0)).toBe(0);
		expect(Number.isInteger(mibpsToBytes(0.333))).toBe(true);
	});
});

describe("STATE_LABELS", () => {
	test("has a Russian label for every state kind", () => {
		const expected: Record<EngineStateKind, string> = {
			checking: "Проверка",
			downloading: "Загрузка",
			stalled: "Простой",
			seeding: "Раздаётся",
			paused: "На паузе",
			completed: "Готово",
			error: "Ошибка",
			metadata: "Метаданные",
		};

		expect(STATE_LABELS).toEqual(expected);
	});
});
