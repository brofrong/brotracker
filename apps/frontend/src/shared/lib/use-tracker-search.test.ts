// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type {
	LiveSearchHandlers,
	TrackerSearchState,
} from "./trpc-subscription";
import { useTrackerSearch } from "./use-tracker-search";

type Row = { torrentId: string };

const searching = (
	source: TrackerSearchState["source"],
): TrackerSearchState => ({ source, status: "searching" });
const done = (
	source: TrackerSearchState["source"],
	found: number,
): TrackerSearchState => ({ source, status: "done", found });
const failed = (source: TrackerSearchState["source"]): TrackerSearchState => ({
	source,
	status: "failed",
	code: "timeout",
	message: "timeout",
});
const rows = (...ids: string[]): Row[] =>
	ids.map((torrentId) => ({ torrentId }));

afterEach(cleanup);

/** The hook on top of streams the test drives by hand. */
function setup(initialKey: string | null = "film") {
	const streams: Array<{
		key: string | null;
		retryFailed: boolean;
		isOpen: boolean;
		handlers: LiveSearchHandlers<Row>;
	}> = [];
	const { result, rerender, unmount } = renderHook(
		({ searchKey }: { searchKey: string | null }) =>
			useTrackerSearch<Row>({
				searchKey,
				subscribe: ({ retryFailed }, handlers) => {
					const stream = {
						key: searchKey,
						retryFailed,
						isOpen: true,
						handlers,
					};
					streams.push(stream);
					return {
						unsubscribe: () => {
							stream.isOpen = false;
						},
					};
				},
			}),
		{ initialProps: { searchKey: initialKey } },
	);
	const stream = (index = streams.length - 1) => {
		const found = streams[index];
		if (!found) {
			throw new Error("no such stream");
		}
		return found;
	};
	return {
		result,
		streams,
		stream,
		unmount,
		search: (searchKey: string | null) => rerender({ searchKey }),
		send: (sources: TrackerSearchState[], results: Row[], index?: number) =>
			act(() => stream(index).handlers.onData({ sources, results })),
	};
}

describe("useTrackerSearch", () => {
	it("counts down to zero while rows arrive tracker by tracker", () => {
		const { result, send } = setup();
		expect(result.current.phase).toBe("connecting");

		send([searching("rutracker"), searching("rutor")], []);
		expect(result.current).toMatchObject({
			phase: "searching",
			pendingCount: 2,
		});

		send([searching("rutracker"), done("rutor", 1)], rows("rutor:1"));
		expect(result.current).toMatchObject({
			phase: "searching",
			pendingCount: 1,
			items: rows("rutor:1"),
		});

		send(
			[done("rutracker", 1), done("rutor", 1)],
			rows("rutracker:1", "rutor:1"),
		);
		expect(result.current).toMatchObject({
			phase: "done",
			pendingCount: 0,
			items: rows("rutracker:1", "rutor:1"),
		});
	});

	it("finishes when a tracker, or every tracker, fails", () => {
		const { result, send } = setup();
		send([failed("rutracker"), searching("rutor")], []);
		expect(result.current).toMatchObject({
			phase: "searching",
			pendingCount: 1,
		});
		send([failed("rutracker"), failed("rutor")], rows("cached"));
		expect(result.current).toMatchObject({
			phase: "done",
			pendingCount: 0,
			items: rows("cached"),
		});
	});

	it("is done at once when no tracker is enabled", () => {
		const { result, send } = setup();
		send([], rows("cached"));
		expect(result.current).toMatchObject({ phase: "done", sources: [] });
	});

	it("a new query cancels the old search and drops its rows", () => {
		const { result, send, search, stream } = setup("one");
		send([searching("rutor")], rows("one:1"));

		search("two");
		expect(stream(0).isOpen).toBe(false);
		expect(stream(1)).toMatchObject({ key: "two", retryFailed: false });
		expect(result.current).toMatchObject({ phase: "connecting", items: [] });

		send([done("rutor", 1)], rows("one:late"), 0);
		expect(result.current).toMatchObject({ phase: "connecting", items: [] });

		search(null);
		expect(stream(1).isOpen).toBe(false);
		expect(result.current.phase).toBe("idle");
	});

	it("closes the stream on unmount", () => {
		const { stream, unmount } = setup();
		unmount();
		expect(stream().isOpen).toBe(false);
	});

	it("stops counting while the connection is down, then resumes", () => {
		const { result, send, stream } = setup();
		send([searching("rutor")], rows("cached"));

		act(() => stream().handlers.onConnectionChange(false));
		expect(result.current).toMatchObject({
			phase: "reconnecting",
			items: rows("cached"),
		});

		send([done("rutor", 1)], rows("rutor:1"));
		expect(result.current.phase).toBe("done");
	});

	it("reports a stream that ended or broke mid-search", () => {
		const { result, send, stream } = setup();
		send([searching("rutor")], []);
		act(() => stream().handlers.onComplete());
		expect(result.current.phase).toBe("error");

		act(() => result.current.retry());
		expect(result.current.phase).toBe("searching");
		act(() => stream().handlers.onError(new Error("boom")));
		expect(result.current.phase).toBe("error");
	});

	it("retry asks failed trackers again and keeps the rows meanwhile", () => {
		const { result, send, stream, streams, search } = setup("one");
		send([failed("rutracker"), done("rutor", 1)], rows("rutor:1"));

		act(() => result.current.retry());
		expect(streams).toHaveLength(2);
		expect(stream()).toMatchObject({ key: "one", retryFailed: true });
		expect(result.current.items).toEqual(rows("rutor:1"));

		search("two");
		expect(stream()).toMatchObject({ key: "two", retryFailed: false });
	});

	it("holds new rows at the end while the list is in use", () => {
		const { result, send } = setup();
		const list = document.createElement("div");
		list.innerHTML = "<button>Download</button>";
		document.body.append(list);
		result.current.listRef.current = list;

		send([searching("rutracker"), done("rutor", 1)], rows("rutor:1"));
		list.querySelector("button")?.focus();
		send(
			[done("rutracker", 1), done("rutor", 1)],
			rows("rutracker:1", "rutor:1"),
		);
		expect(result.current.items).toEqual(rows("rutor:1", "rutracker:1"));
		expect([...result.current.freshIds]).toEqual(["rutracker:1"]);

		act(() => result.current.showFresh());
		expect(result.current.items).toEqual(rows("rutracker:1", "rutor:1"));
		expect(result.current.freshIds.size).toBe(0);
		list.remove();
	});
});
