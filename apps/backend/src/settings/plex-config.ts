import { z } from "zod";

export const cleanupModeSchema = z.enum(["off", "suggest", "auto"]);
export type CleanupMode = z.infer<typeof cleanupModeSchema>;

const serverUrlSchema = z
	.string()
	.trim()
	.transform((value) => value.replace(/\/+$/, ""))
	.refine((value) => value === "" || /^https?:\/\/[^/\s]+/.test(value), {
		message: "Must be an http:// or https:// address",
	});

/** What the person chooses in Settings → Plex. */
export const plexOptionsSchema = z.object({
	/** Address of the media server as brotracker sees it; `""` until it is known. */
	serverUrl: serverUrlSchema,
	/** A torrent goes when its files are deleted outside brotracker. */
	followDeletions: z.boolean(),
	cleanup: z.object({
		mode: cleanupModeSchema,
		/** Watched things go when less than this is free. */
		minFreeGb: z.number().int().min(1).max(100_000),
		/** Never sooner than this after the last view. */
		afterDays: z.number().int().min(1).max(365),
	}),
	importWatchlist: z.boolean(),
	nextSeason: z.boolean(),
	watchButton: z.boolean(),
});

export type PlexOptions = z.infer<typeof plexOptionsSchema>;

export const plexConfigSchema = plexOptionsSchema.extend({
	/** Names this installation to Plex; the token belongs to it. */
	clientId: z.string(),
	token: z.string().nullable(),
	/** Titles that were in the Plex watchlist before the import was switched on are noted down. */
	isWatchlistSeeded: z.boolean(),
	/** Seasons finished before this do not bring the next one. */
	nextSeasonSince: z.string().nullable(),
});

export type PlexConfig = z.infer<typeof plexConfigSchema>;

export type PlexPublic = PlexOptions & { isSignedIn: boolean };

export const DEFAULT_PLEX_CONFIG: Omit<PlexConfig, "clientId"> = {
	serverUrl: "",
	followDeletions: false,
	cleanup: { mode: "off", minFreeGb: 300, afterDays: 14 },
	importWatchlist: false,
	nextSeason: false,
	watchButton: true,
	token: null,
	isWatchlistSeeded: false,
	nextSeasonSince: null,
};

export function toPlexPublic(config: PlexConfig): PlexPublic {
	return {
		serverUrl: config.serverUrl,
		followDeletions: config.followDeletions,
		cleanup: config.cleanup,
		importWatchlist: config.importWatchlist,
		nextSeason: config.nextSeason,
		watchButton: config.watchButton,
		isSignedIn: config.token !== null,
	};
}

export type PlexSettingsStore = {
	load: () => Promise<unknown>;
	save: (config: PlexConfig) => Promise<void>;
};

export function createPlexSettings(deps: {
	store: PlexSettingsStore;
	newId: () => string;
	now: () => string;
}) {
	/** Writes go one after another, so that two of them never undo each other. */
	let queue: Promise<unknown> = Promise.resolve();

	async function load(): Promise<PlexConfig> {
		const parsed = plexConfigSchema.safeParse(await deps.store.load());
		return parsed.success
			? parsed.data
			: { ...DEFAULT_PLEX_CONFIG, clientId: deps.newId() };
	}

	function patch(
		change: (config: PlexConfig) => Partial<PlexConfig>,
	): Promise<PlexConfig> {
		const result = queue.then(async () => {
			const current = await load();
			const updated = { ...current, ...change(current) };
			await deps.store.save(updated);
			return updated;
		});
		queue = result.catch(() => undefined);
		return result;
	}

	return {
		load,
		patch,
		/** Switching an import on starts it from this moment, without the backlog. */
		saveOptions: (options: PlexOptions) =>
			patch((current) => ({
				...options,
				isWatchlistSeeded:
					options.importWatchlist &&
					current.importWatchlist &&
					current.isWatchlistSeeded,
				nextSeasonSince: !options.nextSeason
					? null
					: current.nextSeason
						? current.nextSeasonSince
						: deps.now(),
			})),
	};
}

export type PlexSettings = ReturnType<typeof createPlexSettings>;
