"use client";

import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { ImageOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { LibraryEntry } from "#/shared/lib/title-library";
import { tmdbImageAt } from "#/shared/lib/tmdb-image";
import { titleHref } from "#/shared/ui/app-links";
import { LibraryIcon } from "#/shared/ui/library-badge";

import { useWorkMeta } from "./related-graph";
import {
	type ClusterKind,
	EXPAND_STEP,
	type GraphCluster,
	type GraphWork,
} from "./related-model";

type TitleWork = Extract<GraphWork, { type: "title" }>;

function RowPoster({ src }: { src: string | null }) {
	return (
		<VStack className="shrink-0" width={44}>
			<AspectRatio
				className="overflow-hidden rounded-sm bg-muted"
				fit="cover"
				ratio={2 / 3}
			>
				{src ? (
					<img alt="" loading="lazy" src={src} />
				) : (
					<Center height="100%" width="100%">
						<Icon color="secondary" icon={ImageOff} size="sm" />
					</Center>
				)}
			</AspectRatio>
		</VStack>
	);
}

/**
 * The graph's relations as rows in release order, for phones and for anyone
 * who prefers reading. Seasons and recommendations have their own blocks on
 * the page, so they are not repeated here.
 */
export function RelatedList({
	clusters,
	library,
	labelOf,
	onShowMore,
}: {
	clusters: GraphCluster[];
	library: Record<string, LibraryEntry>;
	labelOf: (kind: ClusterKind) => string;
	onShowMore: (kind: ClusterKind, count: number | null) => void;
}) {
	const { t } = useTranslation("title");
	const workMeta = useWorkMeta();

	return (
		<Grid columns={{ minWidth: 320, max: 2 }} gap={5}>
			{clusters.map((cluster) => {
				const works = cluster.works
					.filter((work): work is TitleWork => work.type === "title")
					.sort((a, b) => (a.item.year ?? 9999) - (b.item.year ?? 9999));
				const canShowMore = cluster.hiddenCount > 0;
				return (
					<VStack key={cluster.id} gap={1} width="100%">
						<Heading level={3}>{labelOf(cluster.id)}</Heading>
						<List density="compact" edge="outset">
							{works.map((work) => {
								const status = library[work.item.titleId]?.status;
								const meta = workMeta(work);
								return (
									<ListItem
										key={work.id}
										description={
											<VStack gap={0}>
												<Text hasTabularNumbers type="supporting">
													{work.isCurrent
														? t("related.current", { meta })
														: meta}
												</Text>
												{work.people.length > 0 ? (
													<Text maxLines={2} type="supporting">
														{work.people.join(", ")}
													</Text>
												) : null}
											</VStack>
										}
										endContent={
											status ? <LibraryIcon status={status} /> : undefined
										}
										href={
											work.isCurrent ? undefined : titleHref(work.item.titleId)
										}
										isSelected={work.isCurrent}
										label={
											<Text maxLines={2} type="inherit">
												{work.item.name}
											</Text>
										}
										startContent={
											<RowPoster src={tmdbImageAt(work.item.poster, "w154")} />
										}
									/>
								);
							})}
						</List>
						{cluster.hasMore ? (
							<VStack hAlign="start">
								<Button
									label={
										canShowMore
											? t("related.showMore", { count: cluster.hiddenCount })
											: t("related.showLess")
									}
									onClick={() =>
										onShowMore(
											cluster.id,
											canShowMore ? cluster.works.length + EXPAND_STEP : null,
										)
									}
									size="sm"
									variant="ghost"
								/>
							</VStack>
						) : null}
					</VStack>
				);
			})}
		</Grid>
	);
}
