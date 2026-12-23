"use client";

import { Carousel } from "@astryxdesign/core/Carousel";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { useTranslation } from "react-i18next";

import type { LibraryEntry } from "#/shared/lib/title-library";
import { tmdbImageAt } from "#/shared/lib/tmdb-image";
import { titleHref } from "#/shared/ui/app-links";
import { LibraryBadge } from "#/shared/ui/library-badge";
import { MediaTile } from "#/shared/ui/media-tile";

import type { RelatedItem } from "./related/related-model";

const TILE_WIDTH = 160;

export function TitleSimilar({
	items,
	library,
}: {
	items: RelatedItem[];
	library: Record<string, LibraryEntry>;
}) {
	const { t } = useTranslation("title");
	return (
		<VStack gap={3} width="100%">
			<Heading level={2}>{t("detail.similarHeading")}</Heading>
			<Carousel gap={3} hasSnap label={t("detail.similarCarouselAria")}>
				{items.map((item) => {
					const held = library[item.titleId];
					return (
						<MediaTile
							key={item.titleId}
							badge={held ? <LibraryBadge status={held.status} /> : null}
							href={titleHref(item.titleId)}
							image={tmdbImageAt(item.poster, "w342")}
							meta={[
								item.year,
								item.rating != null ? `★ ${item.rating.toFixed(1)}` : null,
							]
								.filter((part) => part != null)
								.join(" · ")}
							name={item.name}
							width={TILE_WIDTH}
						/>
					);
				})}
			</Carousel>
		</VStack>
	);
}
