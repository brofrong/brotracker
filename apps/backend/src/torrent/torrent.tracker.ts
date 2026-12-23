import { createTracker } from "@brotracker/rutracker-ts/index";
import { createRutor } from "@brotracker/rutracker-ts/tracker/search-engine/rutor/index";
import {
	parseTorrentId,
	type TrackerSource,
} from "@brotracker/rutracker-ts/tracker/torrent-id";
import type {
	Tracker,
	TrackerInterface,
} from "@brotracker/rutracker-ts/tracker/tracker-interface";
import { eq } from "drizzle-orm";

import { db } from "../db/db";
import { kinozalStore } from "../db/kinozal-store/kinozal-store.schema";
import { rutrackerStore } from "../db/rutracker-store/rutracker-store.schema";
import type {
	KinozalProviderConfig,
	RutrackerProviderConfig,
} from "../db/settings/provider-settings.schema";
import { createProxyAgent } from "../http/proxy-agent";
import {
	loadKinozalConfig,
	loadRutorConfig,
	loadRutrackerConfig,
} from "../settings/provider-config.live";
import { env } from "../utils/env";
import { createKinozalDbStore } from "./kinozal-db-store";
import { probeFastestKinozalMirror } from "./kinozal-mirror";
import { createRutrackerDbStore } from "./rutracker-db-store";

const STORE_ID = "default";

const trackerPromises = new Map<TrackerSource, Promise<TrackerInterface>>();

export class TrackerNotConfiguredError extends Error {
	constructor(source: TrackerSource) {
		super(
			`${sourceLabel(source)} is not configured. Set login and password in Settings.`,
		);
		this.name = "TrackerNotConfiguredError";
	}
}

/** @deprecated Use TrackerNotConfiguredError */
export class RutrackerNotConfiguredError extends TrackerNotConfiguredError {
	constructor() {
		super("rutracker");
		this.name = "RutrackerNotConfiguredError";
	}
}

const SOURCE_LABELS: Record<TrackerSource, string> = {
	rutracker: "RuTracker",
	kinozal: "Kinozal",
	rutor: "RuTor",
};

function sourceLabel(source: TrackerSource): string {
	return SOURCE_LABELS[source];
}

function sourceToTracker(source: "rutracker" | "kinozal"): Tracker {
	return source === "rutracker" ? "Rutracker" : "Kinozal";
}

type LoadedConfig =
	| { kind: "rutracker"; config: RutrackerProviderConfig | null }
	| { kind: "kinozal"; config: KinozalProviderConfig | null };

async function loadConfig(
	source: "rutracker" | "kinozal",
): Promise<LoadedConfig> {
	return source === "rutracker"
		? { kind: "rutracker", config: await loadRutrackerConfig() }
		: { kind: "kinozal", config: await loadKinozalConfig() };
}

function createDbStore(source: "rutracker" | "kinozal") {
	return source === "rutracker"
		? createRutrackerDbStore()
		: createKinozalDbStore();
}

async function createTrackerForSource(
	source: TrackerSource,
): Promise<TrackerInterface> {
	if (source === "rutor") {
		const config = await loadRutorConfig();
		if (!config) {
			throw new TrackerNotConfiguredError(source);
		}
		return createRutor({ proxyAgent: createProxyAgent(config.proxyUrl) });
	}

	const loaded = await loadConfig(source);
	if (!loaded.config) {
		throw new TrackerNotConfiguredError(source);
	}

	let baseUrl: string | undefined;
	if (loaded.kind === "kinozal") {
		baseUrl = loaded.config.autoHost
			? await probeFastestKinozalMirror(loaded.config.proxyUrl)
			: (loaded.config.host ?? undefined);
	}
	const { config } = loaded;

	return createTracker(sourceToTracker(source), {
		auth: {
			login: config.login,
			password: config.password,
		},
		fileStore: createDbStore(source),
		proxyAgent: createProxyAgent(config.proxyUrl),
		cfSolverUrl: env.BYPARR_URL,
		baseUrl,
	});
}

/** Lazy tracker client per source; migrations run before first DB session read/write. */
export function getTracker(
	source: TrackerSource = "rutracker",
): Promise<TrackerInterface> {
	let promise = trackerPromises.get(source);
	if (!promise) {
		const created = createTrackerForSource(source);
		promise = created;
		trackerPromises.set(source, created);
		// A failed attempt (no settings yet, database hiccup) must not stick.
		created.catch(() => {
			if (trackerPromises.get(source) === created) {
				trackerPromises.delete(source);
			}
		});
	}
	return promise;
}

export function getTrackerForTorrentId(
	torrentId: string,
): Promise<TrackerInterface> {
	const { source } = parseTorrentId(torrentId);
	return getTracker(source);
}

/** Enabled providers (login + password configured where the tracker needs them). */
export async function listEnabledTrackers(): Promise<TrackerSource[]> {
	const sources: TrackerSource[] = [];
	const rutracker = await loadRutrackerConfig();
	if (rutracker?.enabled) {
		sources.push("rutracker");
	}
	const kinozal = await loadKinozalConfig();
	if (kinozal?.enabled) {
		sources.push("kinozal");
	}
	const rutor = await loadRutorConfig();
	if (rutor?.enabled) {
		sources.push("rutor");
	}
	return sources;
}

/** Drop cached tracker client(s) so the next call reloads credentials/proxy from DB. */
export function invalidateTracker(source?: TrackerSource): void {
	if (source) {
		trackerPromises.delete(source);
		return;
	}
	trackerPromises.clear();
}

/** Clear CF/session cookies after credential or proxy change. */
export async function clearTrackerSession(
	source: TrackerSource,
): Promise<void> {
	if (source === "rutor") {
		return;
	}
	const table = source === "rutracker" ? rutrackerStore : kinozalStore;
	await db.delete(table).where(eq(table.id, STORE_ID));
}

/** @deprecated Use clearTrackerSession("rutracker") */
export async function clearRutrackerSession(): Promise<void> {
	await clearTrackerSession("rutracker");
}

/** @deprecated Use clearTrackerSession("kinozal") */
export async function clearKinozalSession(): Promise<void> {
	await clearTrackerSession("kinozal");
}
