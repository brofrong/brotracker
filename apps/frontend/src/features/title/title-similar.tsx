"use client";

import { Carousel } from "@astryxdesign/core/Carousel";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { useTranslation } from "react-i18next";

import type { LibraryEntry } from "#/shared/lib/title-library";
import { tmdbImageAt } from "#/shared/lib/tmdb-image";
import { useTitleStatuses } from "#/shared/lib/use-title-statuses";
import { TitleCard, type TitleCardStatus } from "#/shared/ui/title-card";

import type { RelatedItem } from "./related/related-model";

export function TitleSimilar({
	items,
	library,
}: {
	items: RelatedItem[];
	library: Record<string, LibraryEntry>;
}) {
	const { t } = useTranslation("title");
	const statuses = useTitleStatuses();

	/** Statuses know waits and progress; the library still answers without the engine. */
	const statusOf = (titleId: string): TitleCardStatus | undefined => {
		const held = library[titleId]?.status;
		if (held === "downloaded") {
			return { status: held, progress: null };
		}
		const known = statuses[titleId];
		return held && known?.status !== "downloading"
			? { status: held, progress: null }
			: known;
	};

	return (
		<VStack gap={3} width="100%">
			<Heading level={2}>{t("detail.similarHeading")}</Heading>
			<Carousel gap={3} hasSnap label={t("detail.similarCarouselAria")}>
				{items.map((item) => (
					<TitleCard
						key={item.titleId}
						item={{ ...item, poster: tmdbImageAt(item.poster, "w342") }}
						status={statusOf(item.titleId)}
					/>
				))}
			</Carousel>
		</VStack>
	);
}
