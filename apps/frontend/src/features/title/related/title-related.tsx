"use client";

import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import {
	SegmentedControl,
	SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { LibraryEntry } from "#/shared/lib/title-library";

import { MIN_GRAPH_WIDTH } from "./graph-layout";
import { RelatedGraph } from "./related-graph";
import { RelatedList } from "./related-list";
import {
	buildClusters,
	type ClusterKind,
	type RelatedData,
	type RelatedItem,
	type SeasonItem,
} from "./related-model";

const VIEW_STORAGE_KEY = "brotracker.title.relatedView";
type RelatedView = "graph" | "list";

function loadView(): RelatedView {
	try {
		return localStorage.getItem(VIEW_STORAGE_KEY) === "list" ? "list" : "graph";
	} catch {
		return "graph";
	}
}

function saveView(view: RelatedView) {
	try {
		localStorage.setItem(VIEW_STORAGE_KEY, view);
	} catch {
		// private mode: the choice lasts for this visit
	}
}

/** Width of the block itself: the side navigation can be folded, so the viewport is no guide. */
function useElementWidth() {
	const ref = useRef<HTMLElement>(null);
	const [width, setWidth] = useState<number | null>(null);
	useLayoutEffect(() => {
		const element = ref.current;
		if (!element) {
			return;
		}
		setWidth(element.clientWidth);
		const observer = new ResizeObserver(() => setWidth(element.clientWidth));
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	return { ref, width };
}

export function TitleRelated({
	titleId,
	center,
	related,
	isLoading,
	isError,
	onRetry,
	seasons,
	recommendations,
	library,
	onOpenSeasons,
}: {
	titleId: string;
	center: { name: string; poster: string | null; year: number | null };
	related: RelatedData | null;
	isLoading: boolean;
	isError: boolean;
	onRetry: () => void;
	seasons: SeasonItem[];
	recommendations: RelatedItem[];
	library: Record<string, LibraryEntry>;
	onOpenSeasons: () => void;
}) {
	const { t } = useTranslation("title");
	const { ref, width } = useElementWidth();
	const [view, setView] = useState(loadView);
	const [counts, setCounts] = useState<Partial<Record<ClusterKind, number>>>(
		{},
	);

	const clusters = useMemo(
		() => buildClusters({ titleId, related, seasons, recommendations, counts }),
		[titleId, related, seasons, recommendations, counts],
	);
	const listed = clusters.filter(
		(cluster) => cluster.id === "franchise" || cluster.id === "people",
	);
	const fitsGraph = width !== null && width >= MIN_GRAPH_WIDTH;
	const showsGraph = fitsGraph && view === "graph";
	const isEmpty = (fitsGraph ? clusters : listed).length === 0;

	const labelOf = (kind: ClusterKind) =>
		kind === "franchise"
			? (related?.collection?.name ?? t("related.franchise"))
			: t(`related.${kind}`);
	const onShowMore = (kind: ClusterKind, count: number | null) =>
		setCounts((current) => ({ ...current, [kind]: count ?? undefined }));

	const body = () => {
		if (isLoading || width === null) {
			return <Skeleton height={fitsGraph ? 560 : 320} width="100%" />;
		}
		if (showsGraph) {
			return (
				<RelatedGraph
					center={center}
					clusters={clusters}
					labelOf={labelOf}
					library={library}
					onOpenSeasons={onOpenSeasons}
					onShowMore={onShowMore}
					titleId={titleId}
					width={width}
				/>
			);
		}
		return (
			<RelatedList
				clusters={listed}
				labelOf={labelOf}
				library={library}
				onShowMore={onShowMore}
			/>
		);
	};

	return (
		<VStack ref={ref} gap={3} width="100%">
			{isEmpty && !isLoading && !isError ? null : (
				<>
					<HStack gap={3} vAlign="center" wrap="wrap">
						<StackItem size="fill">
							<Heading level={2}>{t("related.heading")}</Heading>
						</StackItem>
						{fitsGraph && !isLoading && !isEmpty ? (
							<SegmentedControl
								label={t("related.viewLabel")}
								onChange={(value) => {
									const next = value === "list" ? "list" : "graph";
									setView(next);
									saveView(next);
								}}
								size="sm"
								value={view}
							>
								<SegmentedControlItem
									label={t("related.viewGraph")}
									value="graph"
								/>
								<SegmentedControlItem
									label={t("related.viewList")}
									value="list"
								/>
							</SegmentedControl>
						) : null}
					</HStack>
					{isError ? (
						<HStack gap={2} vAlign="center" wrap="wrap">
							<Text type="supporting">{t("related.loadFailed")}</Text>
							<Button
								label={t("related.retry")}
								onClick={onRetry}
								size="sm"
								variant="secondary"
							/>
						</HStack>
					) : null}
					{isEmpty && !isLoading ? null : body()}
				</>
			)}
		</VStack>
	);
}
