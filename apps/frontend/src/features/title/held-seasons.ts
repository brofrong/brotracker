import type { LibraryEntry } from "#/shared/lib/title-library";

/** How many regular seasons are fully downloaded; the specials don't count. */
export function countHeldSeasons(
	seasons: Array<{ number: number }>,
	library: LibraryEntry | undefined,
): { have: number; total: number } {
	const regular = seasons.filter((season) => season.number > 0);
	const have = regular.filter(({ number }) => {
		const held = library?.seasons[number];
		return (
			held?.status === "downloaded" &&
			(held.episodes === null || held.episodes.have >= held.episodes.total)
		);
	}).length;
	return { have, total: regular.length };
}
