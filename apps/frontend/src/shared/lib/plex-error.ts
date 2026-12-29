import type { Translate } from "#/shared/i18n/translate";

const PLEX_ERRORS = [
	"not_signed_in",
	"no_server_url",
	"plex_unauthorized",
	"plex_unavailable",
] as const;

export type PlexErrorCode = (typeof PLEX_ERRORS)[number];

export function plexErrorCode(message: string): PlexErrorCode | null {
	return PLEX_ERRORS.find((code) => code === message) ?? null;
}

/** What went wrong with Plex, in words; other messages stay as they are. */
export function plexErrorText(message: string, t: Translate): string {
	const code = plexErrorCode(message);
	if (code) return t(`plexError.${code}`, { ns: "common" });
	return message === "engine_unavailable"
		? t("engine.unavailableTitle", { ns: "common" })
		: message;
}
