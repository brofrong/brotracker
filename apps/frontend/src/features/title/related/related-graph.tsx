"use client";

import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Center } from "@astryxdesign/core/Center";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import {
	Clapperboard,
	ImageOff,
	Layers,
	type LucideIcon,
	ThumbsUp,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import type { LibraryEntry, LibraryStatus } from "#/shared/lib/title-library";
import { tmdbImageAt } from "#/shared/lib/tmdb-image";
import { personHref, titleHref } from "#/shared/ui/app-links";
import { LibraryIcon } from "#/shared/ui/library-badge";

import { useSeasonLabels } from "../title-seasons";
import {
	type Box,
	CENTER_ID,
	connectedTo,
	type GraphSide,
	layoutGraph,
} from "./graph-layout";
import {
	type ClusterKind,
	EXPAND_STEP,
	type GraphCluster,
	type GraphWork,
	personHubId,
	type RelatedPerson,
} from "./related-model";

const EDGE_COLOR: Record<ClusterKind, string> = {
	franchise: "stroke-(--color-data-categorical-blue)",
	seasons: "stroke-(--color-data-categorical-teal)",
	people: "stroke-(--color-data-categorical-purple)",
	recommendations: "stroke-(--color-data-categorical-orange)",
};
const HUB_COLOR: Record<ClusterKind, string> = {
	franchise: "text-(--color-data-categorical-blue)",
	seasons: "text-(--color-data-categorical-teal)",
	people: "text-(--color-data-categorical-purple)",
	recommendations: "text-(--color-data-categorical-orange)",
};
const HUB_ICON: Record<Exclude<ClusterKind, "people">, LucideIcon> = {
	franchise: Clapperboard,
	seasons: Layers,
	recommendations: ThumbsUp,
};

const POSTER_WIDTH = 55;

function boxStyle(box: Box) {
	return { left: box.x, top: box.y, width: box.width, height: box.height };
}

/** The text under a work's name, the same in the graph and in the list. */
export function useWorkMeta() {
	const { t } = useTranslation("title");
	return (work: Extract<GraphWork, { type: "title" }>) =>
		[
			work.part !== null ? t("related.part", { n: work.part }) : null,
			work.item.year,
			work.part === null
				? t(work.item.kind === "films" ? "card.film" : "card.series")
				: null,
		]
			.filter((part) => part != null)
			.join(" · ");
}

function WorkCard({
	work,
	status,
	onOpenSeasons,
}: {
	work: GraphWork;
	status: LibraryStatus | undefined;
	onOpenSeasons: () => void;
}) {
	const { t } = useTranslation("title");
	const workMeta = useWorkMeta();
	const seasonLabels = useSeasonLabels();
	const isTitle = work.type === "title";
	const name = isTitle ? work.item.name : seasonLabels.name(work.season);
	const meta = isTitle ? workMeta(work) : seasonLabels.meta(work.season);
	const poster = tmdbImageAt(
		isTitle ? work.item.poster : work.season.poster,
		"w154",
	);
	const isCurrent = isTitle && work.isCurrent;
	const people = isTitle && work.people.length > 0 ? work.people : null;

	const content = (
		<HStack gap={2} height="100%" vAlign="center" wrap="nowrap">
			<VStack className="shrink-0" width={POSTER_WIDTH}>
				<AspectRatio className="bg-muted" fit="cover" ratio={2 / 3}>
					{poster ? (
						<img alt="" loading="lazy" src={poster} />
					) : (
						<Center height="100%" width="100%">
							<Icon color="secondary" icon={ImageOff} size="sm" />
						</Center>
					)}
				</AspectRatio>
			</VStack>
			<StackItem className="min-w-0 pe-2" size="fill">
				<Text display="block" maxLines={2} type="label">
					{name}
				</Text>
				<HStack gap={1} vAlign="center">
					<Text hasTabularNumbers maxLines={1} type="supporting">
						{isCurrent
							? t("related.current", {
									meta:
										work.part !== null
											? t("related.part", { n: work.part })
											: work.item.year,
								})
							: meta}
					</Text>
					{status ? <LibraryIcon status={status} /> : null}
				</HStack>
			</StackItem>
		</HStack>
	);

	if (isCurrent) {
		return (
			<Card
				aria-current="page"
				className="overflow-hidden"
				height="100%"
				padding={0}
				variant="muted"
			>
				{content}
			</Card>
		);
	}

	const label = [
		name,
		meta,
		people ? t("related.with", { names: people.join(", ") }) : null,
		status ? t(`library.${status}`) : null,
	]
		.filter(Boolean)
		.join(", ");
	return (
		<ClickableCard
			className="overflow-hidden"
			height="100%"
			label={label}
			padding={0}
			{...(isTitle
				? { href: titleHref(work.item.titleId) }
				: { onClick: onOpenSeasons })}
		>
			{content}
		</ClickableCard>
	);
}

function PersonHub({ person }: { person: RelatedPerson }) {
	const { t } = useTranslation("title");
	return (
		<ClickableCard
			height="100%"
			href={personHref(person.id)}
			label={`${person.name}, ${t(`related.roles.${person.role}`)}`}
			padding={1}
			variant="transparent"
		>
			<VStack gap={0.5} hAlign="center" height="100%" vAlign="center">
				<Avatar
					name={person.name}
					size={36}
					src={person.profileUrl ?? undefined}
					tooltip={false}
				/>
				<Text
					className="w-full"
					display="block"
					justify="center"
					maxLines={2}
					type="label"
				>
					{person.name}
				</Text>
				<Text
					className="w-full"
					display="block"
					justify="center"
					maxLines={1}
					type="supporting"
				>
					{t(`related.roles.${person.role}`)}
				</Text>
			</VStack>
		</ClickableCard>
	);
}

function RelationHub({
	kind,
	label,
}: {
	kind: Exclude<ClusterKind, "people">;
	label: string;
}) {
	return (
		<VStack
			className={HUB_COLOR[kind]}
			gap={1}
			hAlign="center"
			height="100%"
			vAlign="center"
		>
			<Icon color="inherit" icon={HUB_ICON[kind]} size="md" />
			<Text
				className="w-full"
				display="block"
				justify="center"
				maxLines={3}
				type="label"
			>
				{label}
			</Text>
		</VStack>
	);
}

export function RelatedGraph({
	width,
	clusters,
	center,
	library,
	titleId,
	labelOf,
	onShowMore,
	onOpenSeasons,
}: {
	width: number;
	clusters: GraphCluster[];
	center: { name: string; poster: string | null; year: number | null };
	library: Record<string, LibraryEntry>;
	titleId: string;
	labelOf: (kind: ClusterKind) => string;
	/** `null` folds the relation back to its initial size. */
	onShowMore: (kind: ClusterKind, count: number | null) => void;
	onOpenSeasons: () => void;
}) {
	const { t } = useTranslation("title");
	const [activeId, setActiveId] = useState<string | null>(null);
	const layout = useMemo(() => layoutGraph(width, clusters), [width, clusters]);
	const lit = useMemo(
		() => (activeId ? connectedTo(layout.edges, activeId) : null),
		[activeId, layout.edges],
	);

	const node = (id: string, children: ReactNode, as?: "li") => {
		const box = layout.boxes[id];
		if (!box) {
			return null;
		}
		const isDimmed = lit !== null && !lit.has(id);
		return (
			<VStack
				key={id}
				as={as}
				className={`absolute transition-opacity ${isDimmed ? "opacity-40" : ""}`}
				onBlur={() => setActiveId(null)}
				onFocus={() => setActiveId(id)}
				onPointerEnter={() => setActiveId(id)}
				onPointerLeave={() => setActiveId(null)}
				style={boxStyle(box)}
			>
				{children}
			</VStack>
		);
	};

	const statusOf = (work: GraphWork): LibraryStatus | undefined =>
		work.type === "title"
			? library[work.item.titleId]?.status
			: library[titleId]?.seasons[work.season.number]?.status;

	const renderCluster = (cluster: GraphCluster) => {
		const more = layout.more[cluster.id];
		const canShowMore = cluster.hiddenCount > 0;
		return (
			<VStack
				key={cluster.id}
				aria-label={labelOf(cluster.id)}
				as="section"
				className="contents"
			>
				{cluster.id === "people"
					? cluster.people.map((person) =>
							node(personHubId(person.id), <PersonHub person={person} />),
						)
					: node(
							cluster.id,
							<RelationHub kind={cluster.id} label={labelOf(cluster.id)} />,
						)}
				<VStack as="ul" className="contents">
					{cluster.works.map((work) =>
						node(
							work.id,
							<WorkCard
								onOpenSeasons={onOpenSeasons}
								status={statusOf(work)}
								work={work}
							/>,
							"li",
						),
					)}
				</VStack>
				{more ? (
					<VStack className="absolute" style={boxStyle(more)}>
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
							width="100%"
						/>
					</VStack>
				) : null}
			</VStack>
		);
	};

	const bySide = (side: GraphSide) =>
		clusters.filter((cluster) => cluster.side === side).map(renderCluster);

	return (
		<VStack
			className="relative mx-auto"
			style={{ width: layout.width, height: layout.height }}
		>
			<svg
				aria-hidden="true"
				className="pointer-events-none absolute inset-0"
				height={layout.height}
				width={layout.width}
			>
				{layout.edges.map((edge) => {
					const isLit = lit !== null && lit.has(edge.from) && lit.has(edge.to);
					return (
						<path
							key={edge.id}
							className={`${EDGE_COLOR[edge.clusterId as ClusterKind]} transition-opacity ${
								lit === null
									? "opacity-60"
									: isLit
										? "opacity-100"
										: "opacity-15"
							}`}
							d={edge.path}
							fill="none"
							strokeWidth={isLit ? 2.5 : 1.5}
						/>
					);
				})}
			</svg>

			{bySide("left")}
			{node(
				CENTER_ID,
				<VStack gap={2} hAlign="center" width="100%">
					<VStack width="100%">
						<AspectRatio
							className="overflow-hidden rounded-lg bg-muted shadow-lg"
							fit="cover"
							ratio={2 / 3}
						>
							{center.poster ? (
								<img alt="" src={tmdbImageAt(center.poster, "w342") ?? ""} />
							) : (
								<Center height="100%" width="100%">
									<Icon color="secondary" icon={ImageOff} size="lg" />
								</Center>
							)}
						</AspectRatio>
					</VStack>
					<VStack gap={0} hAlign="center" width="100%">
						<Text
							display="block"
							justify="center"
							maxLines={2}
							weight="semibold"
						>
							{center.name}
						</Text>
						{center.year != null ? (
							<Text type="supporting">{center.year}</Text>
						) : null}
					</VStack>
				</VStack>,
			)}
			{bySide("right")}
		</VStack>
	);
}
