import { describe, expect, test } from "bun:test";

import { accumulateCounters, type CounterState } from "./transfer-counters";

const zero: CounterState = {
	totalDownloaded: 0,
	totalUploaded: 0,
	lastSessionDownloaded: 0,
	lastSessionUploaded: 0,
};

describe("accumulateCounters", () => {
	test("growth adds the delta to the total", () => {
		const prev: CounterState = {
			totalDownloaded: 1000,
			totalUploaded: 500,
			lastSessionDownloaded: 100,
			lastSessionUploaded: 50,
		};

		const next = accumulateCounters(prev, { downloaded: 150, uploaded: 80 });

		expect(next).toEqual({
			totalDownloaded: 1050,
			totalUploaded: 530,
			lastSessionDownloaded: 150,
			lastSessionUploaded: 80,
		});
	});

	test("a restart (session drops) adds the new session value, not a negative delta", () => {
		const prev: CounterState = {
			totalDownloaded: 10_000,
			totalUploaded: 2_000,
			lastSessionDownloaded: 900,
			lastSessionUploaded: 900,
		};

		const next = accumulateCounters(prev, { downloaded: 50, uploaded: 50 });

		expect(next).toEqual({
			totalDownloaded: 10_050,
			totalUploaded: 2_050,
			lastSessionDownloaded: 50,
			lastSessionUploaded: 50,
		});
	});

	test("two restarts in a row each add their own session value", () => {
		const afterFirstRestart = accumulateCounters(
			{
				totalDownloaded: 10_000,
				totalUploaded: 2_000,
				lastSessionDownloaded: 900,
				lastSessionUploaded: 900,
			},
			{ downloaded: 50, uploaded: 50 },
		);

		const afterSecondRestart = accumulateCounters(afterFirstRestart, {
			downloaded: 30,
			uploaded: 30,
		});

		expect(afterSecondRestart).toEqual({
			totalDownloaded: 10_080,
			totalUploaded: 2_080,
			lastSessionDownloaded: 30,
			lastSessionUploaded: 30,
		});
	});

	test("an unchanged session adds 0", () => {
		const prev: CounterState = {
			totalDownloaded: 500,
			totalUploaded: 500,
			lastSessionDownloaded: 500,
			lastSessionUploaded: 500,
		};

		const next = accumulateCounters(prev, { downloaded: 500, uploaded: 500 });

		expect(next).toEqual(prev);
	});

	test("starts from zero state", () => {
		const next = accumulateCounters(zero, { downloaded: 123, uploaded: 45 });

		expect(next).toEqual({
			totalDownloaded: 123,
			totalUploaded: 45,
			lastSessionDownloaded: 123,
			lastSessionUploaded: 45,
		});
	});
});
