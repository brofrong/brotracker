import { describe, expect, test } from "bun:test";

import { skipWhileRunning } from "./skip-while-running";

describe("skipWhileRunning", () => {
	test("a tick while the previous one is in flight is skipped", async () => {
		let starts = 0;
		let finish!: () => void;
		const guarded = skipWhileRunning(async () => {
			starts += 1;
			await new Promise<void>((resolve) => {
				finish = resolve;
			});
		});

		const first = guarded();
		expect(await guarded()).toBe(false);
		expect(await guarded()).toBe(false);
		expect(starts).toBe(1);

		finish();
		expect(await first).toBe(true);

		const next = guarded();
		expect(starts).toBe(2);
		finish();
		expect(await next).toBe(true);
	});

	test("a failed tick releases the guard", async () => {
		let calls = 0;
		const guarded = skipWhileRunning(async () => {
			calls += 1;
			if (calls === 1) {
				throw new Error("boom");
			}
		});

		await expect(guarded()).rejects.toThrow("boom");
		expect(await guarded()).toBe(true);
		expect(calls).toBe(2);
	});
});
