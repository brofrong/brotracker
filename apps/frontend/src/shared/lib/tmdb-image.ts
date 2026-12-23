const TMDB_SIZE = /(image\.tmdb\.org\/t\/p\/)[^/]+\//;

/** The same TMDB picture in another size, so small tiles don't load full posters. */
export function tmdbImageAt(
	url: string | null,
	size: "w154" | "w342",
): string | null {
	return url?.replace(TMDB_SIZE, `$1${size}/`) ?? null;
}
