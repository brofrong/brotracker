"use client";

import {
	type RefObject,
	useCallback,
	useEffect,
	useEffectEvent,
	useRef,
	useState,
} from "react";

import {
	isListInUse,
	type LiveRows,
	NO_ROWS,
	updateRows,
} from "#/shared/lib/live-rows";
import type {
	LiveSearchHandlers,
	TrackerSearchState,
} from "#/shared/lib/trpc-subscription";

/**
 * - `idle`: nothing to search for;
 * - `connecting`: no answer from the server yet;
 * - `searching`: at least one tracker is still searching;
 * - `reconnecting`: the connection dropped; the search resumes by itself;
 * - `done`: every tracker answered or failed (`sources` is empty when none is
 *   enabled);
 * - `error`: the search itself broke; `retry` starts it again.
 */
export type TrackerSearchPhase =
	"idle" | "connecting" | "searching" | "reconnecting" | "done" | "error";

export type TrackerSearch<TItem> = {
	phase: TrackerSearchPhase;
	/** Every enabled tracker and what it is doing. */
	sources: TrackerSearchState[];
	/** Trackers still searching: the number to count down. */
	pendingCount: number;
	/** Rows in display order: sorted ones, then the `freshIds` ones. */
	items: TItem[];
	/** Rows held at the end of `items` so the rows being read don't move. */
	freshIds: ReadonlySet<string>;
	/** Put the held rows where the sorting wants them. */
	showFresh: () => void;
	/** Search again on the trackers that failed. */
	retry: () => void;
	/** Attach to the element around the rows; tells whether they are in use. */
	listRef: RefObject<HTMLDivElement | null>;
};

type SearchState<TItem> = {
	key: string | null;
	sources: TrackerSearchState[] | null;
	isConnectionLost: boolean;
	isBroken: boolean;
	rows: LiveRows<TItem>;
	/** The last snapshot, in the server's order. */
	sorted: TItem[];
};

function initialState<TItem>(key: string | null): SearchState<TItem> {
	return {
		key,
		sources: null,
		isConnectionLost: false,
		isBroken: false,
		rows: NO_ROWS,
		sorted: [],
	};
}

function countPending(sources: TrackerSearchState[] | null): number {
	return (sources ?? []).filter((s) => s.status === "searching").length;
}

function phaseOf(state: SearchState<unknown>): TrackerSearchPhase {
	if (state.key === null) {
		return "idle";
	}
	if (state.isBroken) {
		return "error";
	}
	if (state.sources && countPending(state.sources) === 0) {
		return "done";
	}
	if (state.isConnectionLost) {
		return "reconnecting";
	}
	return state.sources ? "searching" : "connecting";
}

/**
 * Live tracker search: results arrive tracker by tracker. A new `searchKey`
 * drops the previous search with its rows; `null` means nothing to search.
 *
 * Take the ref out when calling it, `const { listRef, ...search } = …`: the
 * compiler lint treats an object holding a ref as a ref itself.
 */
export function useTrackerSearch<TItem extends { torrentId: string }>({
	searchKey,
	subscribe,
}: {
	/** Changes whenever the search does (query, options, locale…). */
	searchKey: string | null;
	/** One of the live searches in `trpc-subscription.ts`. */
	subscribe: (
		options: { retryFailed: boolean },
		handlers: LiveSearchHandlers<TItem>,
	) => { unsubscribe: () => void };
}): TrackerSearch<TItem> {
	const [stored, setStored] = useState(() => initialState<TItem>(searchKey));
	const [attempt, setAttempt] = useState({ key: searchKey, count: 0 });
	const listRef = useRef<HTMLDivElement>(null);
	const rowsShownAt = useRef<number | null>(null);

	// The key may be ahead of the state for one render; never show old rows.
	const state =
		stored.key === searchKey ? stored : initialState<TItem>(searchKey);
	const retries = attempt.key === searchKey ? attempt.count : 0;

	const open = useEffectEvent(
		(retryFailed: boolean, handlers: LiveSearchHandlers<TItem>) =>
			subscribe({ retryFailed }, handlers),
	);

	useEffect(() => {
		rowsShownAt.current = null;
		setStored(initialState(searchKey));
	}, [searchKey]);

	useEffect(() => {
		if (searchKey === null) {
			return;
		}
		let isCurrent = true;
		const update = (
			change: (state: SearchState<TItem>) => Partial<SearchState<TItem>>,
		) => {
			if (isCurrent) {
				setStored((previous) => ({ ...previous, ...change(previous) }));
			}
		};

		if (retries > 0) {
			update(() => ({ isBroken: false }));
		}

		const subscription = open(retries > 0, {
			onData: ({ sources, results }) => {
				if (!isCurrent) {
					return;
				}
				const now = performance.now();
				const isHeld = isListInUse(
					listRef.current,
					rowsShownAt.current === null ? 0 : now - rowsShownAt.current,
				);
				if (results.length > 0) {
					rowsShownAt.current ??= now;
				}
				update((previous) => ({
					sources,
					isConnectionLost: false,
					rows: updateRows(previous.rows, results, isHeld),
					sorted: results,
				}));
			},
			onConnectionChange: (isConnected) =>
				update(() => ({ isConnectionLost: !isConnected })),
			onError: () => update(() => ({ isBroken: true })),
			// The server ended the stream; fine only if no tracker is left.
			onComplete: () =>
				update(({ sources }) => ({
					isBroken: sources === null || countPending(sources) > 0,
				})),
		});

		return () => {
			isCurrent = false;
			subscription.unsubscribe();
		};
	}, [searchKey, retries]);

	const showFresh = useCallback(() => {
		setStored((previous) => ({
			...previous,
			rows: { items: previous.sorted, freshIds: new Set() },
		}));
	}, []);

	const retry = useCallback(() => {
		setAttempt((previous) => ({
			key: searchKey,
			count: previous.key === searchKey ? previous.count + 1 : 1,
		}));
	}, [searchKey]);

	return {
		phase: phaseOf(state),
		sources: state.sources ?? [],
		pendingCount: countPending(state.sources),
		items: state.rows.items,
		freshIds: state.rows.freshIds,
		showFresh,
		retry,
		listRef,
	};
}
