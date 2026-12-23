"use client";

import { keepPreviousData, useQueries } from "@tanstack/react-query";

import { trpc } from "#/shared/lib/trpc";

import type { Release } from "./release-view";

export type ReleaseCoverState =
	{ status: "loading" } | { status: "ready"; url: string } | { status: "none" };

/** The server takes up to 100 ids at once. */
const CHUNK_SIZE = 50;
const POLL_MS = 1_500;

function chunks<T>(items: T[]): T[][] {
	return Array.from({ length: Math.ceil(items.length / CHUNK_SIZE) }, (_, i) =>
		items.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
	);
}

/**
 * Covers of the releases on screen. The server fetches the missing ones from
 * the trackers, topmost first, and this asks again until each one is there or
 * turns out to have none.
 */
export function useCovers(
	releases: Release[],
): (release: Release) => ReleaseCoverState {
	const missing = releases
		.filter((release) => !release.imageUrl)
		.map((release) => release.torrentId);

	const results = useQueries({
		queries: chunks(missing).map((torrentIds) => ({
			...trpc.torrent.covers.queryOptions({ torrentIds }),
			// New rows make a new request; covers already here must not blink.
			placeholderData: keepPreviousData,
			refetchOnWindowFocus: false,
			refetchInterval: (query: {
				state: { data?: Record<string, ReleaseCoverState> | undefined };
			}) =>
				Object.values(query.state.data ?? {}).some(
					(cover) => cover.status === "loading",
				)
					? POLL_MS
					: (false as const),
		})),
	});

	const isBroken = results.some((result) => result.isError);
	const covers: Record<string, ReleaseCoverState> = Object.assign(
		{},
		...results.map((result) => result.data ?? {}),
	);

	return (release) => {
		if (release.imageUrl) {
			return { status: "ready", url: release.imageUrl };
		}
		return (
			covers[release.torrentId] ?? { status: isBroken ? "none" : "loading" }
		);
	};
}
