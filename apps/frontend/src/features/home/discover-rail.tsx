"use client";

import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Button } from "@astryxdesign/core/Button";
import { Carousel } from "@astryxdesign/core/Carousel";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import {
	SegmentedControl,
	SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { DiscoverCard } from "./discover-card";
import type { DiscoverFeeds, FeedId, TitleMarks } from "./home-view";

export type Rail = {
	id: "trending" | "films" | "series" | "soon";
	/** The two lists the switch flips between; the first one opens. */
	feeds: readonly [FeedId, FeedId];
	showsDates?: boolean;
};

const SKELETON_CARDS = ["a", "b", "c", "d", "e", "f", "g", "h"];

function RailSkeleton() {
	return (
		<HStack className="overflow-hidden" gap={3} width="100%">
			{SKELETON_CARDS.map((key, index) => (
				<VStack className="w-44 shrink-0" key={key}>
					<AspectRatio ratio={1 / 2}>
						<Skeleton index={index} />
					</AspectRatio>
				</VStack>
			))}
		</HStack>
	);
}

/** One heading, a two-way switch and a poster carousel. Loads and fails on its own. */
export function DiscoverRail({
	rail,
	feeds,
	marks,
	isRetrying,
	onRetry,
}: {
	rail: Rail;
	/** `undefined` while the lists are loading. */
	feeds: DiscoverFeeds | undefined;
	marks: TitleMarks;
	isRetrying: boolean;
	onRetry: () => void;
}) {
	const { t } = useTranslation("home");
	const [selected, setSelected] = useState<FeedId>(rail.feeds[0]);
	const heading = t(`rails.${rail.id}`);
	const feed = feeds?.[selected];

	return (
		<VStack gap={3} width="100%">
			<HStack
				gap={3}
				justify="between"
				vAlign="center"
				width="100%"
				wrap="wrap"
			>
				<Heading level={2}>{heading}</Heading>
				<SegmentedControl
					label={heading}
					onChange={(value) => {
						const next = rail.feeds.find((id) => id === value);
						if (next) {
							setSelected(next);
						}
					}}
					size="sm"
					value={selected}
				>
					{rail.feeds.map((id) => (
						<SegmentedControlItem
							key={id}
							label={t(`feeds.${id}`)}
							value={id}
						/>
					))}
				</SegmentedControl>
			</HStack>

			{!feed ? <RailSkeleton /> : null}

			{feed?.status === "ok" ? (
				<Carousel
					gap={3}
					hasSnap
					key={selected}
					label={`${heading}: ${t(`feeds.${selected}`)}`}
				>
					{feed.items.map((item) => (
						<DiscoverCard
							item={item}
							key={item.titleId}
							mark={marks[item.titleId]}
							showsDate={rail.showsDates ?? false}
						/>
					))}
				</Carousel>
			) : null}

			{feed?.status === "empty" ? (
				<Text color="secondary">{t("feedEmpty")}</Text>
			) : null}

			{feed?.status === "error" ? (
				<EmptyState
					actions={
						<Button
							isLoading={isRetrying}
							label={t("retry")}
							onClick={onRetry}
							size="sm"
						/>
					}
					isCompact
					title={t("feedFailed")}
				/>
			) : null}
		</VStack>
	);
}
