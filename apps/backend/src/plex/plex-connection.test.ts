import { describe, expect, test } from "bun:test";

import { createPlexSettings } from "../settings/plex-config";
import { createPlexConnection } from "./plex-connection";
import { type PlexAccount, PlexError, type PlexServer } from "./plex.types";

function setup({ reachable = ["http://b:32400"] } = {}) {
	let stored: unknown = null;
	const settings = createPlexSettings({
		store: {
			load: async () => stored,
			save: async (config) => {
				stored = config;
			},
		},
		newId: () => "client",
		now: () => "2026-12-29T00:00:00.000Z",
	});
	const state = { token: null as string | null, titleReads: 0 };
	const connection = createPlexConnection({
		settings,
		createAccount: () =>
			({
				createPin: async () => ({ id: 5, url: "https://app.plex.tv/auth" }),
				readPin: async () => state.token,
				listServerUrls: async () => ["http://a:32400", "http://b:32400"],
			}) as unknown as PlexAccount,
		createServer: ({ baseUrl }) =>
			({
				identity: async () => {
					if (!reachable.includes(baseUrl)) throw new PlexError("no route");
					return "server-id";
				},
				listTitles: async () => {
					state.titleReads += 1;
					return [{ ratingKey: "10", titleId: "tmdb:films:348" }];
				},
			}) as unknown as PlexServer,
	});
	return { connection, settings, state };
}

describe("plex connection", () => {
	test("signing in keeps the token and the address that answers", async () => {
		const { connection, settings, state } = setup();
		const { pinId } = await connection.startSignIn();
		expect(await connection.finishSignIn(pinId)).toBe(false);
		expect((await settings.load()).token).toBeNull();

		state.token = "secret";
		expect(await connection.finishSignIn(pinId)).toBe(true);
		expect(await settings.load()).toMatchObject({
			token: "secret",
			serverUrl: "http://b:32400",
		});
	});

	test("signs in even when no address answers; the person enters it", async () => {
		const { connection, settings, state } = setup({ reachable: [] });
		state.token = "secret";
		expect(await connection.finishSignIn(5)).toBe(true);
		expect((await settings.load()).serverUrl).toBe("");
		await expect(connection.test()).rejects.toThrow("no_server_url");
	});

	test("links to a title that is in Plex, reading the library once", async () => {
		const { connection, state } = setup();
		expect(await connection.titleUrl("tmdb:films:348")).toBeNull();
		state.token = "secret";
		await connection.finishSignIn(5);

		expect(await connection.titleUrl("tmdb:films:348")).toBe(
			"https://app.plex.tv/desktop/#!/server/server-id/details?key=%2Flibrary%2Fmetadata%2F10",
		);
		expect(await connection.titleUrl("tmdb:films:1")).toBeNull();
		expect(state.titleReads).toBe(1);
	});

	test("signed out: no link and nothing to read", async () => {
		const { connection, state } = setup();
		state.token = "secret";
		await connection.finishSignIn(5);
		await connection.signOut();

		expect(await connection.titleUrl("tmdb:films:348")).toBeNull();
		await expect(connection.getServer()).rejects.toThrow("not_signed_in");
	});
});
