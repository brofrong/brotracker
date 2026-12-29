import { describe, expect, test } from "bun:test";

import { createFileDates } from "./file-dates";
import type { RqbitTorrentDetails } from "./rqbit.types";

const OLD = 1_600_000_000;
const NOW = 1_800_000_000;

type FakeTorrent = {
	hash: string;
	files: string[];
	state: string;
	/** Files that are not downloaded yet. */
	partial?: string[];
};

function setup(torrents: FakeTorrent[]) {
	const disk = new Map(
		torrents
			.flatMap(({ files }) => files)
			.map((name) => [
				`/downloads/${name}`,
				{ size: 10, modifiedMs: OLD * 1000 + 123.456 },
			]),
	);
	const state = { listCalls: 0, broken: new Set<string>() };
	const dates = createFileDates({
		client: {
			listTorrents: async () => {
				state.listCalls += 1;
				return torrents.map((torrent) => ({
					info_hash: torrent.hash,
					output_folder: "/downloads",
					stats: {
						state: torrent.state,
						file_progress: torrent.files.map((name) =>
							torrent.partial?.includes(name) ? 5 : 10,
						),
					},
				})) as unknown as RqbitTorrentDetails[];
			},
			details: async (hash) => {
				if (state.broken.has(hash)) throw new Error("gone");
				return {
					files: torrents
						.find((torrent) => torrent.hash === hash)
						?.files.map((name) => ({ components: [name], length: 10 })),
				} as unknown as RqbitTorrentDetails;
			},
		},
		listFiles: async function* () {
			yield* disk.keys();
		},
		stat: async (file) => {
			const found = disk.get(file);
			return found ? { ...found } : null;
		},
		setModified: async (file, seconds) => {
			const found = disk.get(file);
			if (found) found.modifiedMs = seconds * 1000;
		},
		log: { info: () => {}, warn: () => {} },
	});
	/** What rqbit does to the files of a torrent at the end of its check. */
	const finishCheck = (hash: string) => {
		const torrent = torrents.find((entry) => entry.hash === hash);
		if (!torrent) return;
		torrent.state = "live";
		for (const name of torrent.files) {
			disk.set(`/downloads/${name}`, { size: 10, modifiedMs: NOW * 1000 });
		}
	};
	const modified = (name: string) =>
		(disk.get(`/downloads/${name}`)?.modifiedMs ?? 0) / 1000;
	return { dates, disk, state, finishCheck, modified };
}

describe("file dates", () => {
	test("each torrent gets its dates back once it is checked", async () => {
		const { dates, finishCheck, modified, state } = setup([
			{ hash: "a", files: ["a1", "a2"], state: "initializing" },
			{ hash: "b", files: ["b1"], state: "initializing" },
		]);
		await dates.save();

		finishCheck("a");
		await dates.restore();
		expect([modified("a1"), modified("a2")]).toEqual([OLD, OLD]);

		finishCheck("b");
		expect(modified("b1")).toBe(NOW);
		await dates.restore();
		expect(modified("b1")).toBe(OLD);

		const { listCalls } = state;
		await dates.restore();
		expect(state.listCalls).toBe(listCalls);
	});

	test("a file two torrents share is restored after each of them", async () => {
		const { dates, finishCheck, modified } = setup([
			{ hash: "a", files: ["shared"], state: "initializing" },
			{ hash: "b", files: ["shared"], state: "initializing" },
		]);
		await dates.save();
		finishCheck("a");
		await dates.restore();
		finishCheck("b");
		await dates.restore();
		expect(modified("shared")).toBe(OLD);
	});

	test("leaves alone a file that is downloading, new, or has another size", async () => {
		const { dates, disk, finishCheck, modified } = setup([
			{
				hash: "a",
				files: ["partial", "new", "resized"],
				state: "initializing",
				partial: ["partial"],
			},
		]);
		disk.delete("/downloads/new");
		await dates.save();
		finishCheck("a");
		disk.set("/downloads/resized", { size: 11, modifiedMs: NOW * 1000 });

		await dates.restore();

		expect(["partial", "new", "resized"].map(modified)).toEqual([
			NOW,
			NOW,
			NOW,
		]);
	});

	test("one torrent failing does not hold up the others", async () => {
		const { dates, finishCheck, modified, state } = setup([
			{ hash: "a", files: ["a1"], state: "initializing" },
			{ hash: "b", files: ["b1"], state: "initializing" },
		]);
		state.broken.add("a");
		await dates.save();
		finishCheck("a");
		finishCheck("b");
		await dates.restore();
		expect(modified("b1")).toBe(OLD);
	});
});
