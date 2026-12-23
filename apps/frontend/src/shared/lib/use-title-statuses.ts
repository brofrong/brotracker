"use client";

import { useQuery } from "@tanstack/react-query";

import { trpc } from "#/shared/lib/trpc";

const ACTIVE_POLL_MS = 10_000;

/**
 * Downloaded / downloading / waiting per Title id, for `TitleCard`'s `status`.
 * Polls only while something downloads. Empty until loaded or on error: a
 * card without a status is still a good card.
 */
export function useTitleStatuses() {
	const { data } = useQuery({
		...trpc.title.statuses.queryOptions(),
		refetchInterval: (query) =>
			Object.values(query.state.data ?? {}).some(
				(item) => item.status === "downloading",
			)
				? ACTIVE_POLL_MS
				: false,
	});
	return data ?? {};
}
