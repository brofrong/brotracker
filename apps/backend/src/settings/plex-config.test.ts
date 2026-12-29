import { describe, expect, test } from "bun:test";

import {
	createPlexSettings,
	type PlexOptions,
	plexOptionsSchema,
	toPlexPublic,
} from "./plex-config";

function setup() {
	let stored: unknown = null;
	let id = 0;
	return createPlexSettings({
		store: {
			load: async () => stored,
			save: async (config) => {
				stored = config;
			},
		},
		newId: () => `client-${++id}`,
		now: () => "2026-12-29T00:00:00.000Z",
	});
}

const options = (overrides: Partial<PlexOptions> = {}): PlexOptions => ({
	serverUrl: "http://plex:32400",
	followDeletions: true,
	cleanup: { mode: "suggest", minFreeGb: 300, afterDays: 14 },
	importWatchlist: false,
	nextSeason: false,
	watchButton: true,
	...overrides,
});

describe("plex settings", () => {
	test("nothing is deleted out of the box", async () => {
		const config = await setup().load();
		expect(config.followDeletions).toBe(false);
		expect(config.cleanup.mode).toBe("off");
	});

	test("the client id stays, and saving options keeps the token", async () => {
		const settings = setup();
		const { clientId } = await settings.patch(() => ({ token: "secret" }));
		const saved = await settings.saveOptions(options());

		expect(saved).toMatchObject({ clientId, token: "secret" });
	});

	test("the token never leaves the server", async () => {
		const settings = setup();
		const config = await settings.patch(() => ({ token: "secret" }));

		expect(JSON.stringify(toPlexPublic(config))).not.toContain("secret");
		expect(toPlexPublic(config).isSignedIn).toBe(true);
	});

	test("switching an import on again starts it anew", async () => {
		const settings = setup();
		await settings.saveOptions(options({ importWatchlist: true }));
		await settings.patch(() => ({ isWatchlistSeeded: true }));
		const same = await settings.saveOptions(options({ importWatchlist: true }));
		expect(same.isWatchlistSeeded).toBe(true);

		await settings.saveOptions(options());
		const again = await settings.saveOptions(
			options({ importWatchlist: true }),
		);
		expect(again.isWatchlistSeeded).toBe(false);
	});

	test("the address is an http one, without the trailing slash", () => {
		expect(
			plexOptionsSchema.parse(options({ serverUrl: " http://plex:32400/ " }))
				.serverUrl,
		).toBe("http://plex:32400");
		expect(
			plexOptionsSchema.safeParse(options({ serverUrl: "file:///etc" }))
				.success,
		).toBe(false);
	});
});
