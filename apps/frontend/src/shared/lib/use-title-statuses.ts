"use client";

import type { AppRouter } from "@brotracker/backend/appRouter";
import { useQuery } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";

import { trpc } from "#/shared/lib/trpc";

export type TitleStatuses = inferRouterOutputs<AppRouter>["title"]["statuses"];

const ACTIVE_POLL_MS = 10_000;

/**
 * Downloaded / downloading / waiting per Title id, for `TitleCard`'s `status`.
 * Polls only while something downloads. Empty until loaded or on error: a
 * card without a status is still a good card.
 */
export function useTitleStatuses(): TitleStatuses {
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
