import { describe, expect, test } from "bun:test";

import {
	createProviderConfig,
	MissingSecretError,
	type ProviderStore,
} from "./provider-config";

function memoryStore(
	initial: Record<string, unknown> = {},
): ProviderStore & { data: Record<string, unknown> } {
	const data = { ...initial };
	return {
		data,
		load: async (provider) => data[provider] ?? null,
		save: async (provider, config) => {
			data[provider] = config;
		},
		delete: async (provider) => {
			delete data[provider];
		},
	};
}

describe("provider-config rutracker", () => {
	test("get returns stored password", async () => {
		const store = memoryStore({
			rutracker: {
				login: "alice",
				password: "secret",
				proxyUrl: "socks5://127.0.0.1:1080",
			},
		});
		const providers = createProviderConfig(store);

		await expect(providers.getRutracker()).resolves.toEqual({
			login: "alice",
			password: "secret",
			proxyUrl: "socks5://127.0.0.1:1080",
			enabled: true,
		});
	});

	test("save keeps existing password when incoming password is empty", async () => {
		const store = memoryStore({
			rutracker: {
				login: "alice",
				password: "secret",
				proxyUrl: null,
			},
		});
		const providers = createProviderConfig(store);

		const result = await providers.saveRutracker({
			login: "alice",
			password: "",
			proxyUrl: "http://proxy:8080",
		});

		expect(result.public).toEqual({
			login: "alice",
			password: "secret",
			proxyUrl: "http://proxy:8080",
			enabled: true,
		});
		expect(result.effects).toEqual({
			clearSession: true,
			invalidateTracker: true,
		});
		expect(store.data.rutracker).toEqual({
			login: "alice",
			password: "secret",
			proxyUrl: "http://proxy:8080",
			enabled: true,
		});
	});

	test("save rejects first-time empty password", async () => {
		const providers = createProviderConfig(memoryStore());

		await expect(
			providers.saveRutracker({
				login: "alice",
				password: "",
				proxyUrl: null,
			}),
		).rejects.toBeInstanceOf(MissingSecretError);
	});

	test("save with unchanged credentials does not request invalidation", async () => {
		const store = memoryStore({
			rutracker: {
				login: "alice",
				password: "secret",
				proxyUrl: null,
			},
		});
		const providers = createProviderConfig(store);

		const result = await providers.saveRutracker({
			login: "alice",
			password: "",
			proxyUrl: null,
		});

		expect(result.effects).toEqual({
			clearSession: false,
			invalidateTracker: false,
		});
	});
});

describe("provider-config kinozal", () => {
	test("get defaults enabled to false when unset", async () => {
		const providers = createProviderConfig(memoryStore());

		await expect(providers.getKinozal()).resolves.toEqual({
			login: "",
			password: "",
			proxyUrl: null,
			enabled: false,
			autoHost: true,
			host: null,
		});
	});

	test("get returns stored kinozal config", async () => {
		const store = memoryStore({
			kinozal: {
				login: "kuser",
				password: "kpass",
				proxyUrl: null,
				enabled: true,
			},
		});
		const providers = createProviderConfig(store);

		await expect(providers.getKinozal()).resolves.toEqual({
			login: "kuser",
			password: "kpass",
			proxyUrl: null,
			enabled: true,
			autoHost: true,
			host: null,
		});
	});

	test("save keeps existing password when incoming password is empty", async () => {
		const store = memoryStore({
			kinozal: {
				login: "kuser",
				password: "secret",
				proxyUrl: null,
				enabled: false,
			},
		});
		const providers = createProviderConfig(store);

		const result = await providers.saveKinozal({
			login: "kuser",
			password: "",
			proxyUrl: "http://proxy:8080",
			enabled: true,
		});

		expect(result.public).toEqual({
			login: "kuser",
			password: "secret",
			proxyUrl: "http://proxy:8080",
			enabled: true,
			autoHost: true,
			host: null,
		});
		expect(result.effects).toEqual({
			clearSession: true,
			invalidateTracker: true,
		});
	});

	test("save stores manual host and reports host change effects", async () => {
		const providers = createProviderConfig(memoryStore());

		const result = await providers.saveKinozal({
			login: "kuser",
			password: "secret",
			proxyUrl: null,
			autoHost: false,
			host: "https://kinozal.guru",
		});

		expect(result.public).toMatchObject({
			autoHost: false,
			host: "https://kinozal.guru",
		});
		expect(result.effects).toEqual({
			clearSession: true,
			invalidateTracker: true,
		});
	});

	test("saving with autoHost clears the manual host", async () => {
		const store = memoryStore({
			kinozal: {
				login: "kuser",
				password: "secret",
				proxyUrl: null,
				enabled: true,
				autoHost: false,
				host: "https://kinozal.guru",
			},
		});
		const providers = createProviderConfig(store);

		const result = await providers.saveKinozal({
			login: "kuser",
			password: "",
			proxyUrl: null,
			autoHost: true,
		});

		expect(result.public).toMatchObject({ autoHost: true, host: null });
	});

	test("legacy rutracker rows without enabled default to enabled true", async () => {
		const store = memoryStore({
			rutracker: {
				login: "alice",
				password: "secret",
				proxyUrl: null,
			},
		});
		const providers = createProviderConfig(store);

		await expect(providers.getRutracker()).resolves.toMatchObject({
			enabled: true,
		});
	});
});

describe("provider-config qbittorrent", () => {
	test("get returns stored apiKey", async () => {
		const store = memoryStore({
			qbittorrent: {
				url: "http://qb:8080/",
				apiKey: "key",
				filmsPath: "/films/",
				seriesPath: "/series/",
			},
		});
		const providers = createProviderConfig(store);

		await expect(providers.getQbittorrent()).resolves.toEqual({
			url: "http://qb:8080",
			apiKey: "key",
			filmsPath: "/films",
			seriesPath: "/series",
			isConfigured: true,
		});
	});

	test("save keeps existing apiKey when incoming is empty", async () => {
		const store = memoryStore({
			qbittorrent: {
				url: "http://qb:8080",
				apiKey: "old-key",
				filmsPath: "/films",
				seriesPath: "/series",
			},
		});
		const providers = createProviderConfig(store);

		const result = await providers.saveQbittorrent({
			url: "http://qb:9090/",
			apiKey: "",
			filmsPath: "/movies/",
			seriesPath: "/tv/",
		});

		expect(result.public).toEqual({
			url: "http://qb:9090",
			apiKey: "old-key",
			filmsPath: "/movies",
			seriesPath: "/tv",
			isConfigured: true,
		});
		expect(store.data.qbittorrent).toEqual({
			url: "http://qb:9090",
			apiKey: "old-key",
			filmsPath: "/movies",
			seriesPath: "/tv",
		});
	});

	test("deleteQbittorrent removes the stored row", async () => {
		const store = memoryStore({
			qbittorrent: { url: "http://qb:8080", apiKey: "key" },
		});
		const providers = createProviderConfig(store);

		await providers.deleteQbittorrent();

		expect(store.data.qbittorrent).toBeUndefined();
		await expect(providers.getQbittorrent()).resolves.toEqual({
			url: "",
			apiKey: "",
			filmsPath: "",
			seriesPath: "",
			isConfigured: false,
		});
	});
});

describe("provider-config tmdb", () => {
	test("get returns stored apiKey and proxyUrl", async () => {
		const store = memoryStore({
			tmdb: {
				apiKey: "tmdb-key",
				proxyUrl: "socks5://127.0.0.1:1080",
			},
		});
		const providers = createProviderConfig(store);

		await expect(providers.getTmdb()).resolves.toEqual({
			apiKey: "tmdb-key",
			proxyUrl: "socks5://127.0.0.1:1080",
			isConfigured: true,
		});
	});

	test("get defaults missing proxyUrl to null for legacy rows", async () => {
		const store = memoryStore({
			tmdb: { apiKey: "tmdb-key" },
		});
		const providers = createProviderConfig(store);

		await expect(providers.getTmdb()).resolves.toEqual({
			apiKey: "tmdb-key",
			proxyUrl: null,
			isConfigured: true,
		});
	});

	test("save keeps existing apiKey when incoming is empty", async () => {
		const store = memoryStore({
			tmdb: { apiKey: "old-tmdb", proxyUrl: null },
		});
		const providers = createProviderConfig(store);

		const result = await providers.saveTmdb({
			apiKey: "",
			proxyUrl: "http://proxy:8080",
		});

		expect(result.public).toEqual({
			apiKey: "old-tmdb",
			proxyUrl: "http://proxy:8080",
			isConfigured: true,
		});
		expect(store.data.tmdb).toEqual({
			apiKey: "old-tmdb",
			proxyUrl: "http://proxy:8080",
		});
	});

	test("save clears proxy when empty", async () => {
		const store = memoryStore({
			tmdb: {
				apiKey: "tmdb-key",
				proxyUrl: "socks5://127.0.0.1:1080",
			},
		});
		const providers = createProviderConfig(store);

		const result = await providers.saveTmdb({
			apiKey: "",
			proxyUrl: "",
		});

		expect(result.public.proxyUrl).toBeNull();
		expect(store.data.tmdb).toEqual({
			apiKey: "tmdb-key",
			proxyUrl: null,
		});
	});

	test("save rejects first-time empty apiKey", async () => {
		const providers = createProviderConfig(memoryStore());

		await expect(
			providers.saveTmdb({ apiKey: "", proxyUrl: null }),
		).rejects.toBeInstanceOf(MissingSecretError);
	});
});

describe("provider-config rutor", () => {
	test("is off until enabled and needs no credentials", async () => {
		const store = memoryStore();
		const providers = createProviderConfig(store);

		expect(await providers.getRutor()).toEqual({
			proxyUrl: null,
			enabled: false,
		});

		const saved = await providers.saveRutor({
			proxyUrl: " socks5://proxy:1080 ",
			enabled: true,
		});
		expect(saved.public).toEqual({
			proxyUrl: "socks5://proxy:1080",
			enabled: true,
		});
		expect(saved.effects.invalidateTracker).toBe(true);
		expect(await providers.loadRutor()).toEqual({
			proxyUrl: "socks5://proxy:1080",
			enabled: true,
		});

		const toggled = await providers.saveRutor({
			proxyUrl: "socks5://proxy:1080",
			enabled: false,
		});
		expect(toggled.effects.invalidateTracker).toBe(false);
	});

	test("rejects a malformed proxy", async () => {
		const providers = createProviderConfig(memoryStore());
		await expect(
			providers.saveRutor({ proxyUrl: "ftp://x", enabled: true }),
		).rejects.toThrow();
	});
});
