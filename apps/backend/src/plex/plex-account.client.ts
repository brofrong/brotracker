import { z } from "zod";

import {
	type PlexFetch,
	requestPlex,
	requestPlexList,
	tmdbIdOf,
} from "./plex-http";
import type { PlexAccount } from "./plex.types";

const PLEX_TV = "https://plex.tv/api/v2";
const DISCOVER = "https://discover.provider.plex.tv";
const PRODUCT = "BroTracker";
/** Bigger pages are refused with a 400: Plex Web itself was with 50 (December 2025). */
const WATCHLIST_PAGE_SIZE = 10;

const pinSchema = z.object({
	id: z.number(),
	code: z.string(),
	authToken: z.string().nullish(),
});

const resourcesSchema = z.array(
	z.object({
		provides: z.string().default(""),
		owned: z.boolean().default(false),
		connections: z
			.array(
				z.object({
					address: z.string(),
					port: z.number(),
					uri: z.string(),
					local: z.boolean().default(false),
				}),
			)
			.default([]),
	}),
);

const watchlistSchema = z.object({ guid: z.string(), ratingKey: z.string() });

const metadataSchema = z.object({
	MediaContainer: z.object({
		Metadata: z.array(
			z.object({
				type: z.string(),
				Guid: z.array(z.object({ id: z.string() })).optional(),
			}),
		),
	}),
});

export function createPlexAccount(options: {
	clientId: string;
	fetch?: PlexFetch;
}): PlexAccount {
	const fetchImpl = options.fetch ?? fetch;
	const headers = (token?: string): Record<string, string> => ({
		"X-Plex-Client-Identifier": options.clientId,
		"X-Plex-Product": PRODUCT,
		...(token ? { "X-Plex-Token": token } : {}),
	});

	return {
		async createPin() {
			const { id, code } = await requestPlex(
				fetchImpl,
				`${PLEX_TV}/pins?strong=true`,
				pinSchema,
				{ method: "POST", headers: headers() },
			);
			const query = new URLSearchParams({
				clientID: options.clientId,
				code,
				"context[device][product]": PRODUCT,
			});
			return { id, url: `https://app.plex.tv/auth#?${query.toString()}` };
		},

		async readPin(id) {
			const pin = await requestPlex(
				fetchImpl,
				`${PLEX_TV}/pins/${id}`,
				pinSchema,
				{ headers: headers() },
			);
			return pin.authToken || null;
		},

		async listServerUrls(token) {
			const resources = await requestPlex(
				fetchImpl,
				`${PLEX_TV}/resources?includeHttps=1`,
				resourcesSchema,
				{ headers: headers(token) },
			);
			const connections = resources
				.filter(
					({ owned, provides }) =>
						owned && provides.split(",").includes("server"),
				)
				.flatMap((server) => server.connections)
				// brotracker usually runs next to Plex: the home network goes first.
				.sort((a, b) => Number(b.local) - Number(a.local));
			return [
				...new Set(
					connections.flatMap(({ address, port, uri, local }) =>
						local ? [`http://${address}:${port}`, uri] : [uri],
					),
				),
			];
		},

		listWatchlist: (token) =>
			requestPlexList(
				fetchImpl,
				`${DISCOVER}/library/sections/watchlist/all`,
				watchlistSchema,
				headers(token),
				WATCHLIST_PAGE_SIZE,
			),

		async resolveTitleId(token, { ratingKey }) {
			const { MediaContainer } = await requestPlex(
				fetchImpl,
				`${DISCOVER}/library/metadata/${encodeURIComponent(ratingKey)}`,
				metadataSchema,
				{ headers: headers(token) },
			);
			const [entry] = MediaContainer.Metadata;
			const tmdbId = tmdbIdOf(entry?.Guid);
			if (!entry || !tmdbId) return null;
			if (entry.type === "movie") return `tmdb:films:${tmdbId}`;
			return entry.type === "show" ? `tmdb:tv:${tmdbId}` : null;
		},
	};
}
