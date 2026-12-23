import { describe, expect, test } from "bun:test";

import { coverKey } from "../storage/s3";
import { type CoverPipelineDeps, createCovers } from "./cover-pipeline";

const MINUTE = 60_000;

function setup(ids: string[], overrides: Partial<CoverPipelineDeps> = {}) {
	const keys = new Map<string, string | null>(ids.map((id) => [id, null]));
	const resolved: string[] = [];
	const clock = { now: 0 };
	const resolveImage =
		overrides.resolveImage ??
		(async (id: string) => ({
			status: "found" as const,
			url: `https://img.test/${id}.jpg`,
		}));
	const covers = createCovers({
		loadImageKeys: async (wanted) =>
			new Map([...keys].filter(([id]) => wanted.includes(id))),
		downloadBytes: async () => new Uint8Array([1]),
		optimize: async (bytes) => bytes,
		putCover: async (id) => coverKey(id),
		persistImageKey: async (id, key) => {
			keys.set(id, key);
		},
		publicUrl: (key) => `https://app.test/media/${key}`,
		now: () => clock.now,
		onWarn: () => {},
		...overrides,
		resolveImage: async (id) => {
			resolved.push(id);
			return resolveImage(id);
		},
	});
	return { covers, resolved, clock };
}

describe("covers", () => {
	test("a missing cover is loading, then ready with its URL", async () => {
		const { covers } = setup(["rutracker:1", "kinozal:2", "rutor:3"]);
		const ids = ["rutracker:1", "kinozal:2", "rutor:3"];

		expect(await covers.request(ids)).toEqual({
			"rutracker:1": { status: "loading" },
			"kinozal:2": { status: "loading" },
			"rutor:3": { status: "loading" },
		});
		await covers.whenIdle();

		expect(await covers.request(ids)).toEqual({
			"rutracker:1": {
				status: "ready",
				url: "https://app.test/media/covers/rutracker:1.webp",
			},
			"kinozal:2": {
				status: "ready",
				url: "https://app.test/media/covers/kinozal:2.webp",
			},
			"rutor:3": {
				status: "ready",
				url: "https://app.test/media/covers/rutor:3.webp",
			},
		});
	});

	test("a torrent that isn't cached has no cover and is not fetched", async () => {
		const { covers, resolved } = setup([]);

		expect(await covers.request(["rutor:9"])).toEqual({
			"rutor:9": { status: "none" },
		});
		expect(resolved).toEqual([]);
	});

	test("asking again while it loads doesn't fetch it twice", async () => {
		const { covers, resolved } = setup(["rutor:1"]);

		await covers.request(["rutor:1"]);
		await covers.request(["rutor:1"]);
		await covers.whenIdle();

		expect(resolved).toEqual(["rutor:1"]);
	});

	test("a topic without a picture is left alone for a day", async () => {
		const { covers, resolved, clock } = setup(["rutor:1"], {
			resolveImage: async () => ({ status: "none" }),
		});

		await covers.request(["rutor:1"]);
		await covers.whenIdle();
		clock.now = 60 * MINUTE;

		expect(await covers.request(["rutor:1"])).toEqual({
			"rutor:1": { status: "none" },
		});
		expect(resolved).toEqual(["rutor:1"]);
	});

	const failures: Record<string, Partial<CoverPipelineDeps>> = {
		"tracker error": { resolveImage: async () => ({ status: "failed" }) },
		"download error": { downloadBytes: async () => null },
		"unreadable image": {
			optimize: async () => {
				throw new Error("bad image");
			},
		},
		"storage down": {
			putCover: async () => {
				throw new Error("S3 is down");
			},
		},
	};
	for (const [name, overrides] of Object.entries(failures)) {
		test(`${name}: no cover now, another try in a few minutes`, async () => {
			const { covers, resolved, clock } = setup(["rutor:1"], overrides);

			await covers.request(["rutor:1"]);
			await covers.whenIdle();
			expect(await covers.request(["rutor:1"])).toEqual({
				"rutor:1": { status: "none" },
			});

			clock.now = 6 * MINUTE;
			expect(await covers.request(["rutor:1"])).toEqual({
				"rutor:1": { status: "loading" },
			});
			await covers.whenIdle();
			expect(resolved).toEqual(["rutor:1", "rutor:1"]);
		});
	}

	test("the latest request goes first; a slow tracker holds up only itself", async () => {
		const slow = Promise.withResolvers<void>();
		const older = [1, 2, 3, 4, 5].map((n) => `rutracker:${n}`);
		const { covers, resolved } = setup([...older, "rutracker:9", "kinozal:1"], {
			resolveImage: async (id) => {
				if (id.startsWith("rutracker:")) {
					await slow.promise;
				}
				return { status: "none" };
			},
		});

		await covers.request(older);
		await covers.request(["rutracker:9", "kinozal:1"]);
		expect(resolved).toEqual([
			"rutracker:1",
			"rutracker:2",
			"rutracker:3",
			"kinozal:1",
		]);

		slow.resolve();
		await covers.whenIdle();
		expect(resolved.slice(4)).toEqual([
			"rutracker:9",
			"rutracker:4",
			"rutracker:5",
		]);
	});
});
