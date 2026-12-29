import { z } from "zod";

import {
	type PlexFetch,
	requestPlex,
	requestPlexList,
	tmdbIdOf,
} from "./plex-http";
import type { PlexItem, PlexServer } from "./plex.types";

/** Plex's own numbers for kinds of library entries. */
const TYPE = { film: 1, show: 2, episode: 4 } as const;
/** The profile of the server's owner; sessions may come without a user. */
const OWNER_ACCOUNT_ID = 1;

const identitySchema = z.object({
	MediaContainer: z.object({ machineIdentifier: z.string() }),
});

const sectionsSchema = z.object({
	MediaContainer: z.object({
		Directory: z
			.array(z.object({ key: z.string(), type: z.string() }))
			.default([]),
	}),
});

const itemSchema = z.object({
	ratingKey: z.string(),
	title: z.string(),
	grandparentTitle: z.string().optional(),
	grandparentRatingKey: z.string().optional(),
	year: z.number().optional(),
	parentIndex: z.number().optional(),
	viewCount: z.number().optional(),
	viewOffset: z.number().optional(),
	lastViewedAt: z.number().optional(),
	addedAt: z.number(),
	Media: z
		.array(
			z.object({
				Part: z.array(z.object({ file: z.string().optional() })).default([]),
			}),
		)
		.default([]),
});

const titleSchema = z.object({
	ratingKey: z.string(),
	Guid: z.array(z.object({ id: z.string() })).optional(),
});

const viewSchema = z.object({
	accountID: z.number(),
	ratingKey: z.string().optional(),
	grandparentKey: z.string().optional(),
	parentIndex: z.number().optional(),
	index: z.number().optional(),
	viewedAt: z.number(),
});

const sessionSchema = z.object({
	ratingKey: z.string(),
	User: z.object({ id: z.coerce.number().optional() }).optional(),
});

/** `/library/metadata/3` → `3` */
function keyOf(path: string | undefined): string | null {
	return path?.split("/").pop() || null;
}

function toItem(
	entry: z.infer<typeof itemSchema>,
	kind: PlexItem["kind"],
): PlexItem {
	return {
		ratingKey: entry.ratingKey,
		kind,
		title: entry.grandparentTitle ?? entry.title,
		year: kind === "films" ? (entry.year ?? null) : null,
		showKey: entry.grandparentRatingKey ?? null,
		season: kind === "tv" ? (entry.parentIndex ?? null) : null,
		files: entry.Media.flatMap(({ Part }) =>
			Part.flatMap(({ file }) => file ?? []),
		),
		isWatched: (entry.viewCount ?? 0) > 0,
		isStarted: (entry.viewOffset ?? 0) > 0,
		lastViewedAt: entry.lastViewedAt ? entry.lastViewedAt * 1000 : null,
		addedAt: entry.addedAt * 1000,
	};
}

export function createPlexServer(options: {
	baseUrl: string;
	token: string | null;
	clientId: string;
	fetch?: PlexFetch;
	timeoutMs?: number;
}): PlexServer {
	const fetchImpl = options.fetch ?? fetch;
	const headers: Record<string, string> = {
		"X-Plex-Client-Identifier": options.clientId,
		...(options.token ? { "X-Plex-Token": options.token } : {}),
	};
	const list = <T>(path: string, schema: z.ZodType<T>) =>
		requestPlexList(fetchImpl, `${options.baseUrl}${path}`, schema, headers);

	/** Runs one read per library of films or series and joins the results. */
	async function perSection<T>(
		read: (section: { key: string; kind: PlexItem["kind"] }) => Promise<T[]>,
	): Promise<T[]> {
		const { MediaContainer } = await requestPlex(
			fetchImpl,
			`${options.baseUrl}/library/sections`,
			sectionsSchema,
			{ headers },
		);
		const lists = await Promise.all(
			MediaContainer.Directory.flatMap(({ key, type }) =>
				type === "movie"
					? [read({ key, kind: "films" })]
					: type === "show"
						? [read({ key, kind: "tv" })]
						: [],
			),
		);
		return lists.flat();
	}

	return {
		async identity() {
			const { MediaContainer } = await requestPlex(
				fetchImpl,
				`${options.baseUrl}/identity`,
				identitySchema,
				{ headers, timeoutMs: options.timeoutMs },
			);
			return MediaContainer.machineIdentifier;
		},

		listItems: () =>
			perSection(async ({ key, kind }) => {
				const type = kind === "films" ? TYPE.film : TYPE.episode;
				const entries = await list(
					`/library/sections/${key}/all?type=${type}`,
					itemSchema,
				);
				return entries.map((entry) => toItem(entry, kind));
			}),

		listTitles: () =>
			perSection(async ({ key, kind }) => {
				const type = kind === "films" ? TYPE.film : TYPE.show;
				const entries = await list(
					`/library/sections/${key}/all?type=${type}&includeGuids=1`,
					titleSchema,
				);
				return entries.flatMap(({ ratingKey, Guid }) => {
					const tmdbId = tmdbIdOf(Guid);
					return tmdbId
						? [{ ratingKey, titleId: `tmdb:${kind}:${tmdbId}` }]
						: [];
				});
			}),

		async listViews() {
			const entries = await list(
				"/status/sessions/history/all?sort=viewedAt:desc",
				viewSchema,
			);
			return entries.map((entry) => ({
				accountId: entry.accountID,
				ratingKey: entry.ratingKey ?? null,
				showKey: keyOf(entry.grandparentKey),
				season: entry.parentIndex ?? null,
				episode: entry.index ?? null,
				viewedAt: entry.viewedAt * 1000,
			}));
		},

		async listPlaying() {
			const entries = await list("/status/sessions", sessionSchema);
			return entries.map(({ ratingKey, User }) => ({
				ratingKey,
				accountId: User?.id ?? OWNER_ACCOUNT_ID,
			}));
		},
	};
}
