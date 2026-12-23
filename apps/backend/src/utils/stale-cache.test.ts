import { describe, expect, test } from "bun:test";

import { createStaleCache } from "./stale-cache";

const MIN = 60_000;

function setup() {
	let now = 0;
	const cache = createStaleCache<string>({
		ttlMs: 10 * MIN,
		maxStaleMs: 60 * MIN,
		retryMs: MIN,
		now: () => now,
	});
	return {
		cache,
		advance: (ms: number) => {
			now += ms;
		},
	};
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createStaleCache", () => {
	test("loads once and serves the fresh value", async () => {
		const { cache, advance } = setup();
		let calls = 0;
		const load = async () => `v${++calls}`;

		expect(await cache.get("a", load)).toBe("v1");
		advance(9 * MIN);
		expect(await cache.get("a", load)).toBe("v1");
		expect(calls).toBe(1);
	});

	test("keeps keys apart", async () => {
		const { cache } = setup();
		expect(await cache.get("ru", async () => "ру")).toBe("ру");
		expect(await cache.get("en", async () => "en")).toBe("en");
	});

	test("concurrent callers share one load", async () => {
		const { cache } = setup();
		let calls = 0;
		const load = async () => {
			calls += 1;
			await settle();
			return "v";
		};

		expect(
			await Promise.all([cache.get("a", load), cache.get("a", load)]),
		).toEqual(["v", "v"]);
		expect(calls).toBe(1);
	});

	test("serves the stale value at once and refreshes behind it", async () => {
		const { cache, advance } = setup();
		await cache.get("a", async () => "old");
		advance(11 * MIN);

		expect(await cache.get("a", async () => "new")).toBe("old");
		await settle();
		expect(await cache.get("a", async () => "unused")).toBe("new");
	});

	test("keeps the stale value when a refresh fails and waits before retrying", async () => {
		const { cache, advance } = setup();
		await cache.get("a", async () => "old");
		advance(11 * MIN);
		let failures = 0;
		const fail = async (): Promise<string> => {
			failures += 1;
			throw new Error("down");
		};

		expect(await cache.get("a", fail)).toBe("old");
		await settle();
		expect(await cache.get("a", fail)).toBe("old");
		await settle();
		expect(failures).toBe(1);

		advance(MIN);
		expect(await cache.get("a", fail)).toBe("old");
		await settle();
		expect(failures).toBe(2);
	});

	test("a value older than maxStale is not served", async () => {
		const { cache, advance } = setup();
		await cache.get("a", async () => "old");
		advance(61 * MIN);

		expect(await cache.get("a", async () => "new")).toBe("new");
	});

	test("a failed first load throws and is not remembered", async () => {
		const { cache } = setup();
		await expect(
			cache.get("a", async () => {
				throw new Error("down");
			}),
		).rejects.toThrow("down");
		expect(await cache.get("a", async () => "ok")).toBe("ok");
	});
});
