import type { PlexConfig, PlexSettings } from "../settings/plex-config";
import { createStaleCache } from "../utils/stale-cache";
import { createPlexAccount } from "./plex-account.client";
import { createPlexServer } from "./plex-server.client";
import {
	type PlexAccount,
	PlexError,
	type PlexServer,
	type WatchlistEntry,
} from "./plex.types";

const MINUTE_MS = 60_000;
/** While looking for the server's address: most of the candidates do not answer at all. */
const PROBE_TIMEOUT_MS = 4000;

export type PlexConnectionDeps = {
	settings: PlexSettings;
	createServer?: typeof createPlexServer;
	createAccount?: (options: { clientId: string }) => PlexAccount;
};

type Links = { serverId: string; keys: Map<string, string> };

/** Signs in to Plex and hands out clients for what is configured. */
export function createPlexConnection(deps: PlexConnectionDeps) {
	const createServer = deps.createServer ?? createPlexServer;
	const createAccount = deps.createAccount ?? createPlexAccount;
	const links = createStaleCache<Links>({
		ttlMs: 5 * MINUTE_MS,
		maxStaleMs: 60 * MINUTE_MS,
		retryMs: MINUTE_MS,
	});

	function requireToken(config: PlexConfig): string {
		if (config.token === null) throw new PlexError("not_signed_in");
		return config.token;
	}

	async function getServer(): Promise<PlexServer> {
		const config = await deps.settings.load();
		const token = requireToken(config);
		if (config.serverUrl === "") throw new PlexError("no_server_url");
		return createServer({
			baseUrl: config.serverUrl,
			token,
			clientId: config.clientId,
		});
	}

	/** The first of the account's servers that answers from here; `""` when none does. */
	async function findServerUrl(
		account: PlexAccount,
		token: string,
		clientId: string,
	): Promise<string> {
		const urls = await account.listServerUrls(token).catch(() => []);
		const answers = await Promise.all(
			urls.map((baseUrl) =>
				createServer({ baseUrl, token, clientId, timeoutMs: PROBE_TIMEOUT_MS })
					.identity()
					.then(
						() => true,
						() => false,
					),
			),
		);
		return urls.find((_, index) => answers[index]) ?? "";
	}

	return {
		getServer,

		/** Opens a sign-in; the person confirms it on the returned page. */
		async startSignIn(): Promise<{ pinId: number; url: string }> {
			// Saved first: the token Plex gives belongs to this very client id.
			const { clientId } = await deps.settings.patch(() => ({}));
			const { id, url } = await createAccount({ clientId }).createPin();
			return { pinId: id, url };
		},

		/** `false` until the person has confirmed. */
		async finishSignIn(pinId: number): Promise<boolean> {
			const { clientId, serverUrl } = await deps.settings.load();
			const account = createAccount({ clientId });
			const token = await account.readPin(pinId);
			if (!token) return false;
			const found =
				serverUrl === ""
					? await findServerUrl(account, token, clientId)
					: serverUrl;
			await deps.settings.patch((current) => ({
				token,
				serverUrl: current.serverUrl || found,
				isWatchlistSeeded: false,
			}));
			return true;
		},

		async signOut(): Promise<PlexConfig> {
			return deps.settings.patch(() => ({
				token: null,
				isWatchlistSeeded: false,
			}));
		},

		/** Reads something only a signed-in owner may read. */
		async test(): Promise<void> {
			await (await getServer()).listPlaying();
		},

		async listWatchlist(): Promise<WatchlistEntry[]> {
			const config = await deps.settings.load();
			return createAccount(config).listWatchlist(requireToken(config));
		},

		async resolveTitleId(entry: WatchlistEntry): Promise<string | null> {
			const config = await deps.settings.load();
			return createAccount(config).resolveTitleId(requireToken(config), entry);
		},

		/** Page of a Title in Plex; `null` when it is not there or the button is switched off. */
		async titleUrl(titleId: string): Promise<string | null> {
			const { watchButton, token, serverUrl } = await deps.settings.load();
			if (!watchButton || token === null || serverUrl === "") return null;
			const { serverId, keys } = await links.get(serverUrl, async () => {
				const server = await getServer();
				const [id, titles] = await Promise.all([
					server.identity(),
					server.listTitles(),
				]);
				return {
					serverId: id,
					keys: new Map(
						titles.map((title) => [title.titleId, title.ratingKey]),
					),
				};
			});
			const ratingKey = keys.get(titleId);
			return ratingKey
				? `https://app.plex.tv/desktop/#!/server/${serverId}/details?key=${encodeURIComponent(`/library/metadata/${ratingKey}`)}`
				: null;
		},
	};
}

export type PlexConnection = ReturnType<typeof createPlexConnection>;
