"use client";

import { Carousel } from "@astryxdesign/core/Carousel";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useTranslation } from "react-i18next";

import type { LibraryEntry, LibrarySeason } from "#/shared/lib/title-library";
import { tmdbImageAt } from "#/shared/lib/tmdb-image";
import { LibraryBadge } from "#/shared/ui/library-badge";
import { MediaTile } from "#/shared/ui/media-tile";

import { countHeldSeasons } from "./held-seasons";
import type { SeasonItem } from "./related/related-model";

const TILE_WIDTH = 144;
const LONG_NAME_LENGTH = 15;

export function useSeasonLabels() {
	const { t } = useTranslation("title");
	return {
		name: (season: SeasonItem) =>
			season.name ||
			(season.number === 0
				? t("seasons.specials")
				: t("torrents.seasonOption", { n: season.number })),
		meta: (season: SeasonItem) =>
			[
				season.year,
				season.episodes != null
					? t("seasons.episodes", { count: season.episodes })
					: null,
			]
				.filter((part) => part != null)
				.join(" · "),
	};
}

/** "3 из 13" while a release is incomplete, otherwise the plain status. */
function SeasonBadge({ held }: { held: LibrarySeason }) {
	const { t } = useTranslation("title");
	const { episodes } = held;
	const isPartial = episodes !== null && episodes.have < episodes.total;
	return (
		<LibraryBadge
			label={isPartial ? t("seasons.held", episodes) : undefined}
			status={held.status}
		/>
	);
}

export function TitleSeasons({
	seasons,
	library,
}: {
	seasons: SeasonItem[];
	library: LibraryEntry | undefined;
}) {
	const { t } = useTranslation("title");
	const labels = useSeasonLabels();
	const held = countHeldSeasons(seasons, library);
	/** Named seasons take two lines, "Season 1" doesn't. */
	const hasLongName = seasons.some(
		(season) => labels.name(season).length > LONG_NAME_LENGTH,
	);

	return (
		<VStack gap={3} width="100%">
			<HStack gap={3} vAlign="end" wrap="wrap">
				<Heading level={2}>{t("seasons.heading")}</Heading>
				{held.have > 0 ? (
					<Text type="supporting">{t("seasons.heldCount", held)}</Text>
				) : null}
			</HStack>
			<Carousel gap={3} hasSnap label={t("seasons.heading")}>
				{seasons.map((season) => {
					const heldSeason = library?.seasons[season.number];
					return (
						<MediaTile
							key={season.number}
							badge={heldSeason ? <SeasonBadge held={heldSeason} /> : null}
							hasEvenCaption={hasLongName}
							kind="tv"
							image={tmdbImageAt(season.poster, "w342")}
							meta={labels.meta(season)}
							name={labels.name(season)}
							width={TILE_WIDTH}
						/>
					);
				})}
			</Carousel>
		</VStack>
	);
}
