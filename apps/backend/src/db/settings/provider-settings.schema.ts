import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export type RutrackerProviderConfig = {
	login: string;
	password: string;
	proxyUrl: string | null;
	enabled: boolean;
};

export type KinozalProviderConfig = {
	login: string;
	password: string;
	proxyUrl: string | null;
	enabled: boolean;
	/** When true, probe all mirrors and use the fastest one. */
	autoHost: boolean;
	/** Fixed mirror base URL; only used when autoHost is false. */
	host: string | null;
};

/** RuTor is public: no credentials, only an on/off switch and a way out. */
export type RutorProviderConfig = {
	proxyUrl: string | null;
	enabled: boolean;
};

export type TmdbProviderConfig = {
	apiKey: string;
	proxyUrl: string | null;
};

/** Per-provider app settings (rutracker, kinozal, tmdb, later kinopoisk, …). */
export const providerSettings = pgTable("provider_settings", {
	provider: text("provider").primaryKey(),
	config: jsonb("config").notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
});
