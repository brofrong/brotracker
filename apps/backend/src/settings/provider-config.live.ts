import { eq } from "drizzle-orm";

import { db } from "../db/db";
import { providerSettings } from "../db/settings/provider-settings.schema";
import { createProviderConfig, type ProviderStore } from "./provider-config";

export const dbProviderStore: ProviderStore = {
	load: async (provider) => {
		const rows = await db
			.select({ config: providerSettings.config })
			.from(providerSettings)
			.where(eq(providerSettings.provider, provider))
			.limit(1);
		return rows[0]?.config ?? null;
	},
	save: async (provider, config) => {
		const now = new Date();
		await db
			.insert(providerSettings)
			.values({
				provider,
				config,
				updatedAt: now,
			})
			.onConflictDoUpdate({
				target: providerSettings.provider,
				set: { config, updatedAt: now },
			});
	},
	delete: async (provider) => {
		await db
			.delete(providerSettings)
			.where(eq(providerSettings.provider, provider));
	},
};

export const providerConfig = createProviderConfig(dbProviderStore);

/** Internal full config for tracker/clients — not for settings UI. */
export async function loadRutrackerConfig() {
	return providerConfig.loadRutracker();
}

export async function loadKinozalConfig() {
	return providerConfig.loadKinozal();
}

export async function loadRutorConfig() {
	return providerConfig.loadRutor();
}

export async function loadQbittorrentConfig() {
	return providerConfig.loadQbittorrent();
}

/** Deletes the `qbittorrent` provider row; called once the migration wizard finishes. */
export async function deleteQbittorrent() {
	return providerConfig.deleteQbittorrent();
}

export async function loadTmdbConfig() {
	return providerConfig.loadTmdb();
}

export async function loadDownloadsConfig() {
	return providerConfig.loadDownloads();
}
