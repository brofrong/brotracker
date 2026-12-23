import { useQuery } from "@tanstack/react-query";

import { trpc } from "#/shared/lib/trpc";

export type LibraryStatus = "downloaded" | "downloading";

export type LibrarySeason = {
	status: LibraryStatus;
	episodes: { have: number; total: number } | null;
};

export type LibraryEntry = {
	status: LibraryStatus;
	seasons: Record<number, LibrarySeason>;
};

const NOTHING: Record<string, LibraryEntry> = {};

/** Titles already in the downloads, by Title id; empty until loaded or on failure. */
export function useTitleLibrary(): Record<string, LibraryEntry> {
	const { data } = useQuery({
		...trpc.title.library.queryOptions(),
		staleTime: 60_000,
	});
	return data?.titles ?? NOTHING;
}
