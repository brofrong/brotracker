"use client";

import { Carousel } from "@astryxdesign/core/Carousel";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { useTranslation } from "react-i18next";

import { personHref } from "#/shared/ui/app-links";
import { MediaTile } from "#/shared/ui/media-tile";

const TILE_WIDTH = 128;

export type CastMember = {
	id: number;
	name: string;
	character: string | null;
	profileUrl: string | null;
};

export function TitleCast({ cast }: { cast: CastMember[] }) {
	const { t } = useTranslation("title");
	return (
		<VStack gap={3} width="100%">
			<Heading level={2}>{t("detail.castHeading")}</Heading>
			<Carousel gap={3} hasSnap label={t("detail.castCarouselAria")}>
				{cast.map((member) => (
					<MediaTile
						key={member.id}
						href={personHref(member.id)}
						image={member.profileUrl}
						name={member.name}
						note={member.character}
						kind="person"
						hasEvenCaption
						width={TILE_WIDTH}
					/>
				))}
			</Carousel>
		</VStack>
	);
}
