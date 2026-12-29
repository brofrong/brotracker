import { z } from "zod";

import { PlexError } from "./plex.types";

const REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_PAGE_SIZE = 500;

/** How plex.tv explains a refusal; a server answers with HTML. */
const errorSchema = z.object({ Error: z.object({ message: z.string() }) });

export type PlexFetch = (url: string, init: RequestInit) => Promise<Response>;

export async function requestPlex<T>(
	fetchImpl: PlexFetch,
	url: string,
	schema: z.ZodType<T>,
	init: {
		method?: string;
		headers: Record<string, string>;
		timeoutMs?: number;
	},
): Promise<T> {
	let response: Response;
	try {
		response = await fetchImpl(url, {
			method: init.method ?? "GET",
			headers: { Accept: "application/json", ...init.headers },
			signal: AbortSignal.timeout(init.timeoutMs ?? REQUEST_TIMEOUT_MS),
		});
	} catch (error) {
		throw new PlexError(error instanceof Error ? error.message : String(error));
	}
	if (!response.ok) {
		const { success, data } = errorSchema.safeParse(
			await response.json().catch(() => null),
		);
		throw new PlexError(
			`Plex answered ${response.status}${success ? `: ${data.Error.message}` : ""}`,
			response.status,
		);
	}
	const parsed = schema.safeParse(await response.json().catch(() => null));
	if (!parsed.success) {
		throw new PlexError("Plex answered with something unexpected");
	}
	return parsed.data;
}

const pageSchema = z.object({
	MediaContainer: z.object({
		totalSize: z.number().optional(),
		Metadata: z.array(z.unknown()).default([]),
	}),
});

/** Reads a whole list page by page. An entry of an unexpected shape fails the read. */
export async function requestPlexList<T>(
	fetchImpl: PlexFetch,
	url: string,
	schema: z.ZodType<T>,
	headers: Record<string, string>,
	pageSize = DEFAULT_PAGE_SIZE,
): Promise<T[]> {
	const entries: T[] = [];
	for (;;) {
		const { MediaContainer: page } = await requestPlex(
			fetchImpl,
			url,
			pageSchema,
			{
				headers: {
					...headers,
					"X-Plex-Container-Start": String(entries.length),
					"X-Plex-Container-Size": String(pageSize),
				},
			},
		);
		const parsed = z.array(schema).safeParse(page.Metadata);
		if (!parsed.success) {
			throw new PlexError("Plex answered with something unexpected");
		}
		entries.push(...parsed.data);
		if (
			parsed.data.length === 0 ||
			entries.length >= (page.totalSize ?? entries.length)
		) {
			return entries;
		}
	}
}

/** `tmdb://123` among an item's external ids. */
export function tmdbIdOf(guids: { id: string }[] | undefined): string | null {
	for (const { id } of guids ?? []) {
		const match = /^tmdb:\/\/(\d+)$/.exec(id);
		if (match?.[1]) return match[1];
	}
	return null;
}
