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

import type { SeasonItem } from "./related/related-model";

const TILE_WIDTH = 144;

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
	const regular = seasons.filter((season) => season.number > 0);
	const heldCount = regular.filter(
		(season) => library?.seasons[season.number]?.status === "downloaded",
	).length;

	return (
		<VStack gap={3} width="100%">
			<HStack gap={3} vAlign="end" wrap="wrap">
				<Heading level={2}>{t("seasons.heading")}</Heading>
				{heldCount > 0 ? (
					<Text type="supporting">
						{t("seasons.heldCount", {
							have: heldCount,
							total: regular.length,
						})}
					</Text>
				) : null}
			</HStack>
			<Carousel gap={3} hasSnap label={t("seasons.heading")}>
				{seasons.map((season) => {
					const held = library?.seasons[season.number];
					return (
						<MediaTile
							key={season.number}
							badge={held ? <SeasonBadge held={held} /> : null}
							hasEvenCaption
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
