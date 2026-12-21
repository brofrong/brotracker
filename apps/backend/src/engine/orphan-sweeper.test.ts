import { describe, expect, test } from "bun:test";

import { createOrphanSweeper } from "./orphan-sweeper";

const HASH = "aa".repeat(20);
const READY_SINCE = 1_000_000;

describe("createOrphanSweeper", () => {
	test("absent from 2 lists is kept", () => {
		const sweeper = createOrphanSweeper({
			minAbsentLists: 3,
			minReadyAgeMs: 300_000,
		});
		const knownHashes = [HASH];
		const present = new Set<string>();
		const nowMs = READY_SINCE + 10 * 60 * 1000;

		expect(sweeper.observe(present, knownHashes, READY_SINCE, nowMs)).toEqual(
			[],
		);
		expect(sweeper.observe(present, knownHashes, READY_SINCE, nowMs)).toEqual(
			[],
		);
	});

	test("absent from 3 lists but engine ready for only 60s is kept", () => {
		const sweeper = createOrphanSweeper({
			minAbsentLists: 3,
			minReadyAgeMs: 300_000,
		});
		const knownHashes = [HASH];
		const present = new Set<string>();
		const nowMs = READY_SINCE + 60_000;

		expect(sweeper.observe(present, knownHashes, READY_SINCE, nowMs)).toEqual(
			[],
		);
		expect(sweeper.observe(present, knownHashes, READY_SINCE, nowMs)).toEqual(
			[],
		);
		expect(sweeper.observe(present, knownHashes, READY_SINCE, nowMs)).toEqual(
			[],
		);
	});

	test("absent from 3 lists after 5 min is returned", () => {
		const sweeper = createOrphanSweeper({
			minAbsentLists: 3,
			minReadyAgeMs: 300_000,
		});
		const knownHashes = [HASH];
		const present = new Set<string>();
		const nowMs = READY_SINCE + 300_000;

		expect(sweeper.observe(present, knownHashes, READY_SINCE, nowMs)).toEqual(
			[],
		);
		expect(sweeper.observe(present, knownHashes, READY_SINCE, nowMs)).toEqual(
			[],
		);
		expect(sweeper.observe(present, knownHashes, READY_SINCE, nowMs)).toEqual([
			HASH,
		]);
	});

	test("reappearing resets the absence count", () => {
		const sweeper = createOrphanSweeper({
			minAbsentLists: 3,
			minReadyAgeMs: 300_000,
		});
		const knownHashes = [HASH];
		const absent = new Set<string>();
		const present = new Set([HASH]);
		const nowMs = READY_SINCE + 300_000;

		sweeper.observe(absent, knownHashes, READY_SINCE, nowMs);
		sweeper.observe(absent, knownHashes, READY_SINCE, nowMs);
		sweeper.observe(present, knownHashes, READY_SINCE, nowMs); // reappears, resets the count
		sweeper.observe(absent, knownHashes, READY_SINCE, nowMs);

		expect(sweeper.observe(absent, knownHashes, READY_SINCE, nowMs)).toEqual(
			[],
		);
	});

	test("a hash no longer known (meta row gone) is forgotten, not deleted again", () => {
		const sweeper = createOrphanSweeper({
			minAbsentLists: 3,
			minReadyAgeMs: 300_000,
		});
		const absent = new Set<string>();
		const nowMs = READY_SINCE + 300_000;

		sweeper.observe(absent, [HASH], READY_SINCE, nowMs);
		sweeper.observe(absent, [HASH], READY_SINCE, nowMs);
		expect(sweeper.observe(absent, [HASH], READY_SINCE, nowMs)).toEqual([HASH]);

		// The caller deletes the meta row, so the hash drops out of knownHashes.
		expect(sweeper.observe(absent, [], READY_SINCE, nowMs)).toEqual([]);
	});

	test("reset clears absence counts, so a hash must accumulate absences again from zero", () => {
		const sweeper = createOrphanSweeper({
			minAbsentLists: 3,
			minReadyAgeMs: 300_000,
		});
		const knownHashes = [HASH];
		const absent = new Set<string>();
		const nowMs = READY_SINCE + 300_000;

		sweeper.observe(absent, knownHashes, READY_SINCE, nowMs);
		sweeper.observe(absent, knownHashes, READY_SINCE, nowMs);

		sweeper.reset();

		// Without the reset, the next observe would be the 3rd consecutive absence and would
		// return the hash; after reset it's back to the 1st.
		expect(sweeper.observe(absent, knownHashes, READY_SINCE, nowMs)).toEqual(
			[],
		);
		expect(sweeper.observe(absent, knownHashes, READY_SINCE, nowMs)).toEqual(
			[],
		);
		expect(sweeper.observe(absent, knownHashes, READY_SINCE, nowMs)).toEqual([
			HASH,
		]);
	});
});
