"use client";

import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Icon } from "@astryxdesign/core/Icon";
import { LinkProvider } from "@astryxdesign/core/Link";
import { Overlay } from "@astryxdesign/core/Overlay";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Link } from "@tanstack/react-router";
import {
	CircleCheck,
	Download,
	Hourglass,
	type LucideIcon,
} from "lucide-react";
import { type ComponentPropsWithoutRef, forwardRef } from "react";
import { useTranslation } from "react-i18next";

import { TitlePoster } from "#/shared/ui/title-poster";
import { TitleRating } from "#/shared/ui/title-rating";

export type TitleCardData = {
	titleId: string;
	name: string;
	poster: string | null;
	year: number | null;
	kind: "films" | "tv";
	rating: number | null;
};

/** What the user already has or awaits; see `useTitleStatuses`. */
export type TitleCardStatus = {
	status: "downloaded" | "downloading" | "waiting";
	/** 0–1 while downloading, when known. */
	progress: number | null;
};

type TitleCardProps = {
	item: TitleCardData;
	status?: TitleCardStatus;
	/** `fixed` (default) for carousels, `fill` to take a grid cell. */
	width?: "fixed" | "fill";
};

const STATUS_ICONS: Record<TitleCardStatus["status"], LucideIcon> = {
	downloaded: CircleCheck,
	downloading: Download,
	waiting: Hourglass,
};

const WIDTH_CLASS = { fixed: "w-44 shrink-0", fill: "w-full" } as const;

/** Router link, so a card opens in a new tab like any link. */
const CardLink = forwardRef<HTMLAnchorElement, ComponentPropsWithoutRef<"a">>(
	function CardLink({ href, ...props }, ref) {
		return <Link ref={ref} {...props} to={href ?? "/"} />;
	},
);

function StatusLabel({ status, progress }: TitleCardStatus) {
	const { t } = useTranslation("title");

	return (
		<HStack className="min-w-0" gap={1} vAlign="center">
			<Icon color="primary" icon={STATUS_ICONS[status]} size="xsm" />
			<Text color="primary" hasTabularNumbers maxLines={1} type="supporting">
				{status === "downloading" && progress != null
					? t("card.progress", { percent: Math.floor(progress * 100) })
					: t(`card.${status}`)}
			</Text>
		</HStack>
	);
}

export function TitleCard({ item, status, width = "fixed" }: TitleCardProps) {
	const { t } = useTranslation("title");
	const poster = (
		<TitlePoster
			emptyLabel={t("card.noPoster")}
			imageClassName="transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
			kind={item.kind}
			poster={item.poster}
		/>
	);

	return (
		<LinkProvider component={CardLink}>
			<ClickableCard
				className={`group overflow-hidden ${WIDTH_CLASS[width]}`}
				elevation="low"
				href={`/title/${encodeURIComponent(item.titleId)}`}
				label={item.name}
				padding={0}
			>
				<VStack gap={0} width="100%">
					{item.rating != null || status ? (
						<Overlay
							content={
								<VStack gap={1} width="100%">
									<HStack gap={2} justify="between" vAlign="center">
										{item.rating != null ? (
											<TitleRating rating={item.rating} />
										) : null}
										{status ? <StatusLabel {...status} /> : null}
									</HStack>
									{status?.status === "downloading" &&
									status.progress != null ? (
										<ProgressBar
											isLabelHidden
											label={t("card.downloading")}
											value={status.progress * 100}
										/>
									) : null}
								</VStack>
							}
							position="bottom"
						>
							{poster}
						</Overlay>
					) : (
						poster
					)}
					<VStack padding={2} width="100%">
						{/* Room for a two-line name, so cards of a row or carousel line up. */}
						<VStack
							className="min-h-[calc(2*var(--text-body-size)*var(--text-body-leading)+var(--text-supporting-size)*var(--text-supporting-leading)+var(--spacing-0-5))]"
							gap={0.5}
							width="100%"
						>
							<Text display="block" maxLines={2} type="body" weight="medium">
								{item.name}
							</Text>
							<Text color="secondary" maxLines={1} type="supporting">
								{[
									item.kind === "films" ? t("card.film") : t("card.series"),
									item.year,
								]
									.filter(Boolean)
									.join(" · ")}
							</Text>
						</VStack>
					</VStack>
				</VStack>
			</ClickableCard>
		</LinkProvider>
	);
}

/** Placeholder with the card's proportions. `index` staggers the pulse. */
export function TitleCardSkeleton({
	index = 0,
	width = "fixed",
}: {
	index?: number;
	width?: TitleCardProps["width"];
}) {
	return (
		<VStack aria-hidden className={WIDTH_CLASS[width]} gap={2}>
			<Skeleton className="aspect-2/3" height="auto" index={index} />
			<Skeleton height={16} index={index} width="80%" />
			<Skeleton height={12} index={index} width="50%" />
		</VStack>
	);
}
