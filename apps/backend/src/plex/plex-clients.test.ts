import { describe, expect, test } from "bun:test";

import { createPlexAccount } from "./plex-account.client";
import type { PlexFetch } from "./plex-http";
import { createPlexServer } from "./plex-server.client";
import { PlexError } from "./plex.types";

type Reply = { status?: number; body: unknown };

/** Answers by path and query; remembers what was asked. */
function fakeFetch(
	replies: Record<string, Reply | ((init: RequestInit) => Reply)>,
) {
	const calls: Array<{ url: string; init: RequestInit }> = [];
	const fetch: PlexFetch = async (url, init) => {
		calls.push({ url, init });
		const { pathname, search } = new URL(url);
		const found = replies[pathname + search] ?? { status: 404, body: null };
		const { status = 200, body } =
			typeof found === "function" ? found(init) : found;
		return Response.json(body, { status });
	};
	return { fetch, calls };
}

const container = (content: object) => ({ body: { MediaContainer: content } });

const createServer = (fetch: PlexFetch) =>
	createPlexServer({
		baseUrl: "http://plex:32400",
		token: "secret",
		clientId: "client",
		fetch,
	});

const SECTIONS = container({
	Directory: [
		{ key: "1", type: "movie" },
		{ key: "2", type: "show" },
		{ key: "3", type: "artist" },
	],
});

describe("plex server client", () => {
	test("reads films and episodes with their files; music is left out", async () => {
		const { fetch, calls } = fakeFetch({
			"/library/sections": SECTIONS,
			"/library/sections/1/all?type=1": container({
				Metadata: [
					{
						ratingKey: "10",
						title: "Alien",
						year: 1979,
						addedAt: 100,
						viewCount: 1,
						lastViewedAt: 200,
						Media: [{ Part: [{ file: "/tor/movies/Alien.mkv" }] }],
					},
				],
			}),
			"/library/sections/2/all?type=4": container({
				Metadata: [
					{
						ratingKey: "20",
						title: "Pilot",
						grandparentTitle: "Lost",
						grandparentRatingKey: "18",
						parentIndex: 1,
						index: 1,
						viewOffset: 5000,
						addedAt: 100,
						Media: [{ Part: [{ file: "/tor/tv/Lost/E1.mkv" }] }],
					},
				],
			}),
		});

		expect(await createServer(fetch).listItems()).toEqual([
			{
				ratingKey: "10",
				kind: "films",
				title: "Alien",
				year: 1979,
				showKey: null,
				season: null,
				files: ["/tor/movies/Alien.mkv"],
				isWatched: true,
				isStarted: false,
				lastViewedAt: 200_000,
				addedAt: 100_000,
			},
			{
				ratingKey: "20",
				kind: "tv",
				title: "Lost",
				year: null,
				showKey: "18",
				season: 1,
				files: ["/tor/tv/Lost/E1.mkv"],
				isWatched: false,
				isStarted: true,
				lastViewedAt: null,
				addedAt: 100_000,
			},
		]);
		for (const { url, init } of calls) {
			expect(url).not.toContain("secret");
			expect(init.headers).toMatchObject({ "X-Plex-Token": "secret" });
		}
	});

	test("reads a long history to its end", async () => {
		const total = 501;
		const { fetch } = fakeFetch({
			"/status/sessions/history/all?sort=viewedAt:desc": (init) => {
				const headers = new Headers(init.headers);
				const start = Number(headers.get("X-Plex-Container-Start"));
				const size = Number(headers.get("X-Plex-Container-Size"));
				return container({
					totalSize: total,
					Metadata: Array.from(
						{ length: Math.min(size, total - start) },
						(_, index) => ({
							accountID: 1,
							ratingKey: String(start + index),
							grandparentKey: "/library/metadata/18",
							viewedAt: 1,
						}),
					),
				});
			},
		});

		const views = await createServer(fetch).listViews();
		expect(views).toHaveLength(total);
		expect(views.at(-1)).toMatchObject({ ratingKey: "500", showKey: "18" });
	});

	test("an empty list is a list; a failure or nonsense is an error", async () => {
		const path = "/status/sessions";
		expect(
			await createServer(
				fakeFetch({ [path]: container({ size: 0 }) }).fetch,
			).listPlaying(),
		).toEqual([]);
		for (const reply of [
			{ status: 401, body: null },
			{ body: "<html>" },
			container({ Metadata: [{ title: "no key" }] }),
		]) {
			await expect(
				createServer(fakeFetch({ [path]: reply }).fetch).listPlaying(),
			).rejects.toBeInstanceOf(PlexError);
		}
	});

	test("somebody playing without a user is the owner", async () => {
		const { fetch } = fakeFetch({
			"/status/sessions": container({
				Metadata: [
					{ ratingKey: "1", User: {} },
					{ ratingKey: "2", User: { id: "7" } },
				],
			}),
		});
		expect(await createServer(fetch).listPlaying()).toEqual([
			{ ratingKey: "1", accountId: 1 },
			{ ratingKey: "2", accountId: 7 },
		]);
	});
});

describe("plex account client", () => {
	test("signs in with a pin that is empty until confirmed", async () => {
		let authToken: string | null = null;
		const { fetch } = fakeFetch({
			"/api/v2/pins?strong=true": { body: { id: 5, code: "abc", authToken } },
			"/api/v2/pins/5": () => ({ body: { id: 5, code: "abc", authToken } }),
		});
		const account = createPlexAccount({ clientId: "client", fetch });

		const { id, url } = await account.createPin();
		expect(id).toBe(5);
		expect(url).toStartWith(
			"https://app.plex.tv/auth#?clientID=client&code=abc",
		);
		expect(await account.readPin(5)).toBeNull();
		authToken = "token";
		expect(await account.readPin(5)).toBe("token");
	});

	test("offers the account's own servers, the home network first", async () => {
		const connection = (address: string, local: boolean) => ({
			address,
			port: 32400,
			uri: `https://${address}.plex.direct:32400`,
			local,
		});
		const { fetch } = fakeFetch({
			"/api/v2/resources?includeHttps=1": {
				body: [
					{
						provides: "server",
						owned: true,
						connections: [
							connection("8.8.8.8", false),
							connection("192.168.1.2", true),
						],
					},
					{
						provides: "server",
						owned: false,
						connections: [connection("9.9.9.9", false)],
					},
					{ provides: "player", owned: true, connections: [] },
				],
			},
		});
		expect(
			await createPlexAccount({ clientId: "c", fetch }).listServerUrls("t"),
		).toEqual([
			"http://192.168.1.2:32400",
			"https://192.168.1.2.plex.direct:32400",
			"https://8.8.8.8.plex.direct:32400",
		]);
	});

	test("reads a long watchlist to its end in pages Plex accepts", async () => {
		const total = 45;
		const { fetch } = fakeFetch({
			"/library/sections/watchlist/all": (init) => {
				const headers = new Headers(init.headers);
				const start = Number(headers.get("X-Plex-Container-Start"));
				const size = Number(headers.get("X-Plex-Container-Size"));
				// Plex Web itself was refused with 50; 10 went through.
				if (size > 10) {
					return {
						status: 400,
						body: {
							Error: {
								message: "Invalid value provided for x-plex-container-size!",
							},
						},
					};
				}
				return container({
					totalSize: total,
					Metadata: Array.from(
						{ length: Math.min(size, total - start) },
						(_, index) => ({
							guid: `plex://movie/${start + index}`,
							ratingKey: String(start + index),
						}),
					),
				});
			},
		});

		const entries = await createPlexAccount({
			clientId: "c",
			fetch,
		}).listWatchlist("t");
		expect(new Set(entries.map(({ guid }) => guid)).size).toBe(total);
	});

	test("an error says what Plex did not like", async () => {
		const { fetch } = fakeFetch({
			"/library/sections/watchlist/all": {
				status: 400,
				body: { Error: { message: "Invalid value" } },
			},
		});
		const account = createPlexAccount({ clientId: "c", fetch });
		await expect(account.listWatchlist("t")).rejects.toThrow(
			"Plex answered 400: Invalid value",
		);
	});

	test("finds the TMDB title of a watchlist entry", async () => {
		const metadata = (type: string, ids: string[]) =>
			container({ Metadata: [{ type, Guid: ids.map((id) => ({ id })) }] });
		const { fetch } = fakeFetch({
			"/library/metadata/a": metadata("movie", ["imdb://tt1", "tmdb://348"]),
			"/library/metadata/b": metadata("show", ["tmdb://4607"]),
			"/library/metadata/c": metadata("movie", ["imdb://tt2"]),
		});
		const account = createPlexAccount({ clientId: "c", fetch });
		const resolve = (ratingKey: string) =>
			account.resolveTitleId("t", { guid: ratingKey, ratingKey });

		expect(await resolve("a")).toBe("tmdb:films:348");
		expect(await resolve("b")).toBe("tmdb:tv:4607");
		expect(await resolve("c")).toBeNull();
	});
});
