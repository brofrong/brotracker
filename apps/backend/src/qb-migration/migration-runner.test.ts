import { describe, expect, test } from "bun:test";

import type { Engine } from "../engine/engine.types";
import { createMigrationRunner, type QbClient } from "./migration-runner";
import type { PlannedItem } from "./plan-migration";

function plannedItem(overrides: Partial<PlannedItem> = {}): PlannedItem {
	return {
		hash: "aa".repeat(20),
		name: "Some.Movie.2024",
		savePath: "/downloads/films",
		contentPath: "/downloads/films/Some.Movie.2024",
		isMultiFile: false,
		addedOn: 1_700_000_000,
		tags: "",
		skippedFiles: [],
		fileCount: 1,
		topicId: "rutracker:1",
		outputFolder: "/downloads/films",
		checkPath: "/downloads/films/Some.Movie.2024",
		status: "ready",
		...overrides,
	};
}

type FakeEngineOpts = {
	/** `torrentStats` sequence per hash; the last entry repeats once exhausted. */
	statsSequence?: Record<
		string,
		Array<{
			state: "initializing" | "paused" | "live" | "error";
			progressBytes: number;
			totalBytes: number;
			finished: boolean;
		} | null>
	>;
};

function createFakeEngine(opts: FakeEngineOpts = {}, calls: string[] = []) {
	const statsCallCount: Record<string, number> = {};

	const engine: Engine = {
		status: () => ({ state: "ready" }) as never,
		listTorrents: async () => [],
		previewTorrent: async () => {
			throw new Error("not used");
		},
		addTorrent: async (input) => {
			const outputFolder =
				"outputFolder" in input.target ? input.target.outputFolder : "?";
			calls.push(
				`add:${outputFolder}:${input.topicId}:${input.paused}:${JSON.stringify(input.onlyFiles ?? null)}`,
			);
			return { infoHash: "aa".repeat(20) };
		},
		pause: async () => {
			throw new Error("not used");
		},
		resume: async (hashes) => {
			calls.push(`resume:${JSON.stringify(hashes)}`);
		},
		remove: async () => {
			throw new Error("not used");
		},
		torrentStats: async (hash) => {
			const sequence = opts.statsSequence?.[hash] ?? [];
			const i = statsCallCount[hash] ?? 0;
			statsCallCount[hash] = i + 1;
			const entry = sequence[Math.min(i, sequence.length - 1)];
			calls.push(`stats:${hash}:${JSON.stringify(entry)}`);
			return entry ?? null;
		},
		getTransferStats: async () => {
			throw new Error("not used");
		},
		getFreeSpace: async () => null,
		getLimits: async () => ({ downloadBps: null, uploadBps: null }),
		setLimits: async () => {},
		applySavedLimits: async () => {},
	};

	return { engine, calls };
}

function createFakeQb(
	opts: {
		exportTorrent?: (hash: string) => Promise<Uint8Array>;
		pause?: (hash: string) => Promise<void>;
	} = {},
	calls: string[] = [],
) {
	const qb: QbClient = {
		exportTorrent: async (hash) => {
			calls.push(`export:${hash}`);
			return opts.exportTorrent
				? await opts.exportTorrent(hash)
				: new Uint8Array([1, 2, 3]);
		},
		pause: async (hash) => {
			calls.push(`pause:${hash}`);
			if (opts.pause) {
				await opts.pause(hash);
			}
		},
		deleteKeepFiles: async (hash) => {
			calls.push(`delete:${hash}`);
		},
	};
	return { qb, calls };
}

async function waitUntil(
	predicate: () => boolean,
	timeoutMs = 2000,
): Promise<void> {
	const start = Date.now();
	while (!predicate()) {
		if (Date.now() - start > timeoutMs) {
			throw new Error("waitUntil timed out");
		}
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
}

describe("createMigrationRunner", () => {
	test("found torrent: exportTorrent -> pause -> addTorrent(paused) -> ... -> resume, ends done", async () => {
		const hash = "aa".repeat(20);
		// Both fakes log into the same array, so the order assertions below prove the
		// real cross-system sequence (qb export -> qb pause -> engine add), not just
		// each fake's own internal order.
		const calls: string[] = [];
		const { engine } = createFakeEngine(
			{
				statsSequence: {
					[hash]: [
						{
							state: "live",
							progressBytes: 1000,
							totalBytes: 1000,
							finished: true,
						},
					],
				},
			},
			calls,
		);
		const { qb } = createFakeQb({}, calls);

		const runner = createMigrationRunner({
			qb,
			engine,
			pathExists: async () => true,
			sleep: async () => {},
			now: () => Date.now(),
		});

		runner.run([plannedItem({ hash })]);
		await waitUntil(() => !runner.status().running);

		const status = runner.status();
		expect(status.items).toEqual([
			{
				hash,
				name: "Some.Movie.2024",
				status: "done",
				foundPercent: null,
				error: null,
			},
		]);

		const exportIdx = calls.findIndex((c) => c.startsWith("export:"));
		const pauseIdx = calls.findIndex((c) => c.startsWith("pause:"));
		const addIdx = calls.findIndex((c) => c.startsWith("add:"));
		const resumeIdx = calls.findIndex((c) => c.startsWith("resume:"));
		expect(exportIdx).toBe(0);
		expect(pauseIdx).toBeGreaterThan(exportIdx);
		expect(addIdx).toBeGreaterThan(pauseIdx);
		expect(resumeIdx).toBeGreaterThan(addIdx);
		expect(calls[addIdx]).toContain(`add:/downloads/films:rutracker:1:true`);
		expect(calls[resumeIdx]).toBe(`resume:["${hash}"]`);
	});

	test("ready item with no outputFolder (defensive): failed without touching qb", async () => {
		const hash = "99".repeat(20);
		const { engine } = createFakeEngine();
		const { qb, calls: qbCalls } = createFakeQb();

		const runner = createMigrationRunner({
			qb,
			engine,
			pathExists: async () => true,
			sleep: async () => {},
			now: () => Date.now(),
		});

		runner.run([plannedItem({ hash, outputFolder: null })]);
		await waitUntil(() => !runner.status().running);

		const items = runner.status().items;
		expect(items[0]).toMatchObject({ hash, status: "failed" });
		expect(qbCalls).toEqual([]);
	});

	test("engine check ends in error state: failed, no resume", async () => {
		const hash = "77".repeat(20);
		const { engine, calls: engineCalls } = createFakeEngine({
			statsSequence: {
				[hash]: [
					{
						state: "error",
						progressBytes: 0,
						totalBytes: 1000,
						finished: false,
					},
				],
			},
		});
		const { qb } = createFakeQb();

		const runner = createMigrationRunner({
			qb,
			engine,
			pathExists: async () => true,
			sleep: async () => {},
			now: () => Date.now(),
		});

		runner.run([plannedItem({ hash })]);
		await waitUntil(() => !runner.status().running);

		const items = runner.status().items;
		expect(items[0]?.status).toBe("failed");
		expect(items[0]?.foundPercent).toBeNull();
		expect(engineCalls.some((c) => c.startsWith("resume:"))).toBe(false);
	});

	test("missing content path: missing, addTorrent never called", async () => {
		const hash = "bb".repeat(20);
		const { engine } = createFakeEngine();
		const { qb, calls: qbCalls } = createFakeQb();

		const runner = createMigrationRunner({
			qb,
			engine,
			pathExists: async () => false,
			sleep: async () => {},
			now: () => Date.now(),
		});

		runner.run([plannedItem({ hash })]);
		await waitUntil(() => !runner.status().running);

		expect(runner.status().items).toEqual([
			{
				hash,
				name: "Some.Movie.2024",
				status: "missing",
				foundPercent: null,
				error: null,
			},
		]);
		expect(qbCalls).toEqual([]);
	});

	test("40% found: partial with foundPercent 40, no resume", async () => {
		const hash = "cc".repeat(20);
		const { engine, calls: engineCalls } = createFakeEngine({
			statsSequence: {
				[hash]: [
					{
						state: "live",
						progressBytes: 400,
						totalBytes: 1000,
						finished: false,
					},
				],
			},
		});
		const { qb } = createFakeQb();

		const runner = createMigrationRunner({
			qb,
			engine,
			pathExists: async () => true,
			sleep: async () => {},
			now: () => Date.now(),
		});

		runner.run([plannedItem({ hash })]);
		await waitUntil(() => !runner.status().running);

		expect(runner.status().items).toEqual([
			{
				hash,
				name: "Some.Movie.2024",
				status: "partial",
				foundPercent: 40,
				error: null,
			},
		]);
		expect(engineCalls.some((c) => c.startsWith("resume:"))).toBe(false);
	});

	test("export throws: failed, next item still runs", async () => {
		const hashA = "dd".repeat(20);
		const hashB = "ee".repeat(20);
		const { engine } = createFakeEngine({
			statsSequence: {
				[hashB]: [
					{
						state: "live",
						progressBytes: 1,
						totalBytes: 1,
						finished: true,
					},
				],
			},
		});
		const { qb } = createFakeQb({
			exportTorrent: async (hash) => {
				if (hash === hashA) {
					throw new Error("export failed");
				}
				return new Uint8Array([1]);
			},
		});

		const runner = createMigrationRunner({
			qb,
			engine,
			pathExists: async () => true,
			sleep: async () => {},
			now: () => Date.now(),
		});

		runner.run([
			plannedItem({ hash: hashA, name: "A" }),
			plannedItem({ hash: hashB, name: "B" }),
		]);
		await waitUntil(() => !runner.status().running);

		const items = runner.status().items;
		expect(items[0]).toEqual({
			hash: hashA,
			name: "A",
			status: "failed",
			foundPercent: null,
			error: "export failed",
		});
		expect(items[1]).toEqual({
			hash: hashB,
			name: "B",
			status: "done",
			foundPercent: null,
			error: null,
		});
	});

	test("no_mapping / already_in_engine items are skipped without touching qb or engine", async () => {
		const { engine, calls: engineCalls } = createFakeEngine();
		const { qb, calls: qbCalls } = createFakeQb();

		const runner = createMigrationRunner({
			qb,
			engine,
			pathExists: async () => true,
			sleep: async () => {},
			now: () => Date.now(),
		});

		runner.run([
			plannedItem({
				hash: "f0".repeat(20),
				status: "no_mapping",
				outputFolder: null,
				checkPath: null,
			}),
			plannedItem({
				hash: "f1".repeat(20),
				status: "already_in_engine",
				outputFolder: null,
				checkPath: null,
			}),
		]);
		await waitUntil(() => !runner.status().running);

		const items = runner.status().items;
		expect(items.map((i) => i.status)).toEqual(["skipped", "skipped"]);
		expect(qbCalls).toEqual([]);
		expect(engineCalls).toEqual([]);
	});

	test("a second run while one is running throws", () => {
		const hash = "12".repeat(20);
		const { engine } = createFakeEngine({
			statsSequence: {
				[hash]: [
					{
						state: "initializing",
						progressBytes: 0,
						totalBytes: 0,
						finished: false,
					},
				],
			},
		});
		const { qb } = createFakeQb();

		const runner = createMigrationRunner({
			qb,
			engine,
			pathExists: async () => true,
			sleep: async () => new Promise(() => {}), // never resolves: keeps the job "running"
			now: () => Date.now(),
		});

		runner.run([plannedItem({ hash })]);
		expect(() => runner.run([plannedItem({ hash })])).toThrow();
	});

	test("removeFromQb deletes each hash keeping files", async () => {
		const { engine } = createFakeEngine();
		const { qb, calls: qbCalls } = createFakeQb();

		const runner = createMigrationRunner({
			qb,
			engine,
			pathExists: async () => true,
			sleep: async () => {},
			now: () => Date.now(),
		});

		await runner.removeFromQb(["h1", "h2"]);
		expect(qbCalls).toEqual(["delete:h1", "delete:h2"]);
	});
});
