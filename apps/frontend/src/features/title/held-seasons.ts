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

export type SeasonChoice = { number: number; isHeld: boolean };

/** Seasons that can be downloaded: aired, regular ones, the newest first. */
export function downloadableSeasons(
	seasons: Array<{
		number: number;
		year: number | null;
		episodes: number | null;
	}>,
	library: LibraryEntry | undefined,
	currentYear: number,
): SeasonChoice[] {
	return seasons
		.filter(
			({ number, year, episodes }) =>
				number > 0 && year !== null && year <= currentYear && episodes !== 0,
		)
		.map((season) => ({
			number: season.number,
			isHeld: countHeldSeasons([season], library).have > 0,
		}))
		.sort((a, b) => b.number - a.number);
}
