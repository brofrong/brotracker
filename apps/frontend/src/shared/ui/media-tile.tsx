"use client";

import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Card } from "@astryxdesign/core/Card";
import { Center } from "@astryxdesign/core/Center";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Icon } from "@astryxdesign/core/Icon";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { UserRound } from "lucide-react";
import type { ReactNode } from "react";

import { TitlePoster } from "#/shared/ui/title-poster";

export type MediaTileProps = {
	name: string;
	image: string | null;
	/** What the picture shows; picks the placeholder for a missing one. */
	kind: "films" | "tv" | "person";
	/** Where the tile leads; without it the tile is not interactive. */
	href?: string;
	/** Short facts under the name: year, rating, kind. */
	meta?: ReactNode;
	/** One more line: a role, a job. */
	note?: string | null;
	/** Mark in the corner of the picture. */
	badge?: ReactNode;
	width?: number | "100%";
	/** Keeps room for a two-line name, so tiles of a carousel line up. */
	hasEvenCaption?: boolean;
};

const EVEN_CAPTION_CLASS =
	"min-h-[calc(2*var(--text-body-size)*var(--text-body-leading)+var(--text-supporting-size)*var(--text-supporting-leading)+var(--spacing-0-5))]";

/** A picture with a caption: a Title poster, a season, a person. */
export function MediaTile({
	name,
	image,
	kind,
	href,
	meta,
	note,
	badge,
	width = "100%",
	hasEvenCaption = false,
}: MediaTileProps) {
	const content = (
		<VStack gap={0} width="100%">
			<VStack className="relative" width="100%">
				{kind === "person" ? (
					<AspectRatio className="bg-muted" fit="cover" ratio={2 / 3}>
						{image ? (
							<img alt="" loading="lazy" src={image} />
						) : (
							<Center height="100%" width="100%">
								<Icon color="secondary" icon={UserRound} size="lg" />
							</Center>
						)}
					</AspectRatio>
				) : (
					<TitlePoster kind={kind} poster={image} />
				)}
				{badge ? (
					<VStack className="absolute start-2 top-2" hAlign="start">
						{badge}
					</VStack>
				) : null}
			</VStack>
			<VStack padding={2} width="100%">
				<VStack
					className={hasEvenCaption ? EVEN_CAPTION_CLASS : undefined}
					gap={0.5}
					width="100%"
				>
					<Text display="block" maxLines={2} weight="medium">
						{name}
					</Text>
					{meta ? (
						<Text
							display="block"
							hasTabularNumbers
							maxLines={1}
							type="supporting"
						>
							{meta}
						</Text>
					) : null}
					{note ? (
						<Text
							display="block"
							maxLines={hasEvenCaption ? 1 : 2}
							type="supporting"
						>
							{note}
						</Text>
					) : null}
				</VStack>
			</VStack>
		</VStack>
	);

	if (!href) {
		return (
			<Card className="shrink-0 overflow-hidden" padding={0} width={width}>
				{content}
			</Card>
		);
	}
	return (
		<ClickableCard
			className="shrink-0 overflow-hidden"
			href={href}
			label={name}
			padding={0}
			width={width}
		>
			{content}
		</ClickableCard>
	);
}
