import { describe, expect, test } from "bun:test";

import { createDiskSync } from "./disk-sync";
import {
	EMPTY_FILE_STATE,
	type TorrentFileState,
} from "./engine-torrent.repository";
import type { TorrentFiles } from "./engine.types";

const TV = "/downloads/tv";

function show(
	id: string,
	files: string[],
	overrides: Partial<TorrentFiles> = {},
): TorrentFiles {
	const folder = `${TV}/${id}`;
	return {
		id,
		name: id,
		topicId: null,
		folder,
		state: "live",
		isKept: false,
		isCompleted: true,
		files: files.map((name, index) => ({
			index,
			path: `${folder}/${name}`,
			length: 1000,
			included: true,
			isDone: true,
			playable: name.endsWith(".mkv"),
			isSample: false,
		})),
		...overrides,
	};
}

/** A disk, an engine and the stored states, small enough to change by hand. */
function setup(torrents: TorrentFiles[]) {
	const disk = new Map<string, number>();
	for (const torrent of torrents) {
		for (const file of torrent.files) disk.set(file.path, file.length);
	}
	const states = new Map<string, TorrentFileState>();
	const calls = {
		removed: [] as string[],
		excluded: [] as string[][],
		reopened: [] as string[],
	};
	const flags = { enabled: true, quiet: false };
	const sync = createDiskSync({
		root: "/downloads",
		isEnabled: async () => flags.enabled,
		listTorrentFiles: async () => torrents,
		listFileStates: async () => new Map(states),
		saveSeenFiles: async (hash, seenFiles) => {
			states.set(hash, {
				...(states.get(hash) ?? EMPTY_FILE_STATE),
				seenFiles,
			});
		},
		removeTorrent: async ({ id }) => {
			calls.removed.push(id);
		},
		excludeGoneFiles: async (hash, paths) => {
			calls.excluded.push([hash, ...paths]);
			const state = states.get(hash) ?? EMPTY_FILE_STATE;
			states.set(hash, { ...state, goneFiles: [...state.goneFiles, ...paths] });
			for (const file of torrents.find(({ id }) => id === hash)?.files ?? []) {
				if (paths.includes(file.path)) file.included = false;
			}
		},
		reopen: async (hash) => {
			calls.reopened.push(hash);
		},
		isQuietHour: () => flags.quiet,
		fs: {
			allocatedBytes: async (file) => disk.get(file) ?? null,
			isEmptyDir: async (dir) =>
				![...disk.keys()].some((file) => file.startsWith(`${dir}/`)),
			unlink: async (file) => {
				disk.delete(file);
			},
		},
		log: { info: () => {}, warn: () => {} },
	});
	const ticks = async (count: number) => {
		for (let i = 0; i < count; i++) await sync.tick();
	};
	return { sync, disk, states, calls, flags, ticks };
}

const other = () => show("other", ["E01.mkv"]);

describe("disk sync", () => {
	test("removes a torrent whose videos are gone, after a second look", async () => {
		const { disk, calls, ticks } = setup([
			show("a", ["E01.mkv", "E02.mkv", "E01.srt"]),
			other(),
		]);
		await ticks(1);
		disk.delete(`${TV}/a/E01.mkv`);
		disk.delete(`${TV}/a/E02.mkv`);

		await ticks(1);
		expect(calls.removed).toEqual([]);
		await ticks(1);
		expect(calls.removed).toEqual(["a"]);
	});

	test("a file that comes back in between was not deleted", async () => {
		const { disk, calls, ticks } = setup([show("a", ["E01.mkv"]), other()]);
		await ticks(1);
		disk.delete(`${TV}/a/E01.mkv`);
		await ticks(1);
		disk.set(`${TV}/a/E01.mkv`, 1000);
		await ticks(1);
		disk.delete(`${TV}/a/E01.mkv`);
		await ticks(1);

		expect(calls.removed).toEqual([]);
	});

	test("a file never seen complete is not a deleted one", async () => {
		const torrent = show("a", ["E01.mkv"]);
		torrent.files[0]!.isDone = false;
		const { disk, calls, ticks } = setup([torrent, other()]);
		disk.delete(`${TV}/a/E01.mkv`);

		await ticks(5);

		expect(calls.removed).toEqual([]);
	});

	test("one deleted episode is excluded, its leftover removed, the torrent reopened at night", async () => {
		const { disk, calls, flags, ticks } = setup([
			show("a", ["E01.mkv", "E02.mkv"]),
			other(),
		]);
		await ticks(1);
		disk.delete(`${TV}/a/E01.mkv`);
		await ticks(2);
		expect(calls.excluded).toEqual([["a", `${TV}/a/E01.mkv`]]);
		expect(calls.removed).toEqual([]);
		expect(calls.reopened).toEqual([]);

		// rqbit makes the file again: empty, or with a neighbour's piece in it.
		disk.set(`${TV}/a/E01.mkv`, 10);
		flags.quiet = true;
		await ticks(2);
		expect(disk.has(`${TV}/a/E01.mkv`)).toBe(false);
		expect(calls.reopened).toEqual(["a"]);
	});

	test("a whole file put back by hand stays", async () => {
		const { disk, ticks } = setup([show("a", ["E01.mkv", "E02.mkv"]), other()]);
		await ticks(1);
		disk.delete(`${TV}/a/E01.mkv`);
		await ticks(2);
		disk.set(`${TV}/a/E01.mkv`, 1000);
		await ticks(1);

		expect(disk.has(`${TV}/a/E01.mkv`)).toBe(true);
	});

	test("notices what was deleted while brotracker was down, though rqbit made it anew", async () => {
		const { sync, disk, calls, ticks } = setup([
			show("a", ["E01.mkv"]),
			other(),
		]);
		await ticks(1);
		disk.delete(`${TV}/a/E01.mkv`);
		await sync.beforeEngineStart();
		disk.set(`${TV}/a/E01.mkv`, 0);

		await ticks(1);

		expect(calls.removed).toEqual(["a"]);
	});

	test("an unmounted disk deletes nothing", async () => {
		const { disk, calls, ticks } = setup([show("a", ["E01.mkv"]), other()]);
		await ticks(1);
		disk.clear();

		await ticks(5);

		expect(calls.removed).toEqual([]);
	});

	test("half of the library vanishing at once deletes nothing", async () => {
		const torrents = Array.from({ length: 8 }, (_, i) =>
			show(`t${i}`, ["E01.mkv"]),
		);
		const { disk, calls, ticks } = setup(torrents);
		await ticks(1);
		for (let i = 0; i < 5; i++) disk.delete(`${TV}/t${i}/E01.mkv`);

		await ticks(5);

		expect(calls.removed).toEqual([]);
	});

	test("does nothing while switched off", async () => {
		const { disk, calls, flags, ticks } = setup([
			show("a", ["E01.mkv"]),
			other(),
		]);
		await ticks(1);
		flags.enabled = false;
		disk.delete(`${TV}/a/E01.mkv`);

		await ticks(5);

		expect(calls.removed).toEqual([]);
	});
});
