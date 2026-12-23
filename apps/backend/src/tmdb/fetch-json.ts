import { fetchWithProxy } from "../http/fetch-with-proxy";
import type { TmdbCredentials } from "../settings/provider-settings";
import { logger } from "../utils/logger";

const TMDB_BASE = "https://api.themoviedb.org/3";

/** GETs a TMDB v3 path; `null` on any HTTP or network failure (logged, never with the key). */
export async function fetchTmdbJson<T>(
	path: string,
	credentials: TmdbCredentials,
	language: string,
): Promise<T | null> {
	const url = `${TMDB_BASE}${path}${
		path.includes("?") ? "&" : "?"
	}api_key=${encodeURIComponent(credentials.apiKey)}&language=${encodeURIComponent(language)}`;

	try {
		const response = await fetchWithProxy(url, {
			headers: {
				Accept: "application/json",
			},
			proxyUrl: credentials.proxyUrl,
		});

		if (!response.ok) {
			logger.warn({ path, status: response.status }, "tmdb fetch failed");
			return null;
		}

		return (await response.json()) as T;
	} catch (err) {
		logger.warn(
			{ path, err: err instanceof Error ? err.message : String(err) },
			"tmdb fetch error",
		);
		return null;
	}
}
