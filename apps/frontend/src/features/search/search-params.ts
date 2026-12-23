import { TRACKER_SOURCES } from "@brotracker/rutracker-ts/tracker/torrent-id";
import z from "zod";

import { RELEASE_KINDS } from "./release-kind";

/** `titles`: films and series, the default. `any`: releases on the trackers. */
export type SearchMode = "titles" | "any";

export const RELEASE_SORTS = [
	"seeds",
	"newest",
	"largest",
	"smallest",
] as const;

export const QUALITIES = ["4K", "1080p", "720p", "SD"] as const;

/**
 * `/search` params; an unknown value is dropped, not an error page. The
 * defaults stay out of the URL, so old `/search?search=…` links are the same.
 */
export const searchParamsSchema = z.object({
	// `?search=1917` reaches the route as a number.
	search: z.coerce.string().optional().catch(undefined),
	mode: z.enum(["any"]).optional().catch(undefined),
	kind: z.enum(RELEASE_KINDS).optional().catch(undefined),
	quality: z.enum(QUALITIES).optional().catch(undefined),
	tracker: z.enum(TRACKER_SOURCES).optional().catch(undefined),
	alive: z.literal(true).optional().catch(undefined),
	/** Left out: best quality first, as the server sorts. */
	sort: z.enum(RELEASE_SORTS).optional().catch(undefined),
});

export type SearchParams = z.infer<typeof searchParamsSchema>;

export type ReleaseFilters = Pick<
	SearchParams,
	"kind" | "quality" | "tracker" | "alive" | "sort"
>;

export function modeOf(params: SearchParams): SearchMode {
	return params.mode ?? "titles";
}

/** A new search in a mode. Filters belong to the results they were set on. */
export function searchFor(mode: SearchMode, query: string): SearchParams {
	const search = query.trim();
	return {
		...(search ? { search } : {}),
		...(mode === "any" ? { mode } : {}),
	};
}
