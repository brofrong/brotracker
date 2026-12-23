"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { useEntryAnimation } from "@astryxdesign/core/hooks";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { MediaTheme } from "@astryxdesign/core/theme";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, Check, Download, Hourglass, Star } from "lucide-react";
import { type SVGProps, useState } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import type { TitleCardStatus } from "#/shared/ui/title-card";

import {
	formatReleaseDay,
	type SpotlightItem,
	type TitleStatuses,
} from "./home-view";

function FilledStarIcon(props: SVGProps<SVGSVGElement>) {
	return <Star {...props} fill="currentColor" />;
}

/** Backdrop under a scrim made of the dark body color, so the text reads on any picture. */
function Backdrop({ src }: { src: string }) {
	const entryStyle = useEntryAnimation("fadeIn");
	return (
		<VStack
			aria-hidden
			className="absolute inset-0"
			xstyle={entryStyle ?? undefined}
		>
			<img
				alt=""
				className="absolute inset-x-0 top-0 h-3/5 w-full object-cover object-top lg:h-full"
				src={src}
			/>
			<VStack className="absolute inset-0 bg-linear-to-t from-body from-40% via-body/70 via-70% to-transparent lg:from-0% lg:via-body/60 lg:via-50%" />
			<VStack className="absolute inset-0 hidden bg-linear-to-r from-body/90 via-body/40 to-transparent lg:flex" />
		</VStack>
	);
}

const STATUS_BADGE = {
	downloaded: { variant: "success", icon: Check },
	downloading: { variant: "info", icon: Download },
	waiting: { variant: "warning", icon: Hourglass },
} as const;

/** The same words as on the poster cards, sized for the big block. */
function StatusBadge({ status, progress }: TitleCardStatus) {
	const { t } = useTranslation("title");
	const { variant, icon } = STATUS_BADGE[status];
	const label = t(`card.${status}`);
	return (
		<Badge
			icon={<Icon icon={icon} size="xsm" />}
			label={
				status === "downloading" && progress != null
					? `${label} ${t("card.progress", { percent: Math.floor(progress * 100) })}`
					: label
			}
			variant={variant}
		/>
	);
}

function Facts({
	item,
	status,
}: {
	item: SpotlightItem;
	status?: TitleCardStatus;
}) {
	const { t } = useTranslation("home");
	const { bcp47 } = useLocale();
	const day = item.releaseDate
		? formatReleaseDay(item.releaseDate, bcp47)
		: null;
	const facts = [
		t(`kind.${item.kind}`),
		day && item.year != null ? `${day} ${item.year}` : item.year,
		item.genres.slice(0, 3).join(", "),
	].filter(Boolean);

	return (
		<HStack gap={3} vAlign="center" wrap="wrap">
			{item.rating != null ? (
				<HStack gap={1} vAlign="center">
					<Icon color="warning" icon={FilledStarIcon} size="sm" />
					<Text hasTabularNumbers weight="bold">
						{item.rating.toLocaleString(bcp47, {
							minimumFractionDigits: 1,
							maximumFractionDigits: 1,
						})}
					</Text>
				</HStack>
			) : null}
			<Text>{facts.join(" · ")}</Text>
			{status ? <StatusBadge {...status} /> : null}
		</HStack>
	);
}

/** The big block on top: one trending Title at a time, the rest a tap away. */
export function Spotlight({
	items,
	statuses,
}: {
	items: SpotlightItem[];
	statuses: TitleStatuses;
}) {
	const navigate = useNavigate();
	const { t } = useTranslation("home");
	const { isMobile } = useAppShellMobile();
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const item = items.find(({ titleId }) => titleId === selectedId) ?? items[0];
	if (!item) {
		return null;
	}

	return (
		<MediaTheme mode="dark">
			<Card
				className="relative overflow-hidden"
				elevation="med"
				padding={0}
				width="100%"
			>
				<Backdrop key={item.backdrop} src={item.backdrop} />
				<HStack
					className="relative min-h-120 p-4 pt-32 md:p-8"
					gap={6}
					justify="between"
					vAlign="end"
					width="100%"
					wrap="wrap"
				>
					<StackItem className="min-w-0 max-w-2xl basis-80" size="fill">
						<VStack gap={3}>
							<Text weight="semibold">
								{t("spotlight.eyebrow", { place: item.place })}
							</Text>
							<Heading
								level={2}
								maxLines={2}
								type={isMobile ? "display-3" : "display-2"}
							>
								{item.name}
							</Heading>
							<Facts item={item} status={statuses[item.titleId]} />
							<Text display="block" maxLines={3}>
								{item.overview}
							</Text>
							<HStack>
								<Button
									endContent={<Icon icon={ArrowRight} size="sm" />}
									label={t("spotlight.open")}
									onClick={() =>
										void navigate({
											to: "/title/$id",
											params: { id: item.titleId },
										})
									}
									size="lg"
									variant="primary"
								/>
							</HStack>
						</VStack>
					</StackItem>

					{items.length > 1 ? (
						<HStack aria-label={t("spotlight.pick")} gap={2} role="group">
							{items.map((other) => {
								const isSelected = other === item;
								return (
									<VStack
										aria-label={other.name}
										aria-pressed={isSelected}
										as="button"
										className={`w-14 cursor-pointer overflow-hidden rounded-lg transition-opacity md:w-16 ${
											isSelected
												? "ring-2 ring-primary"
												: "opacity-60 hover:opacity-100"
										}`}
										key={other.titleId}
										onClick={() => setSelectedId(other.titleId)}
									>
										<AspectRatio fit="cover" ratio={2 / 3}>
											{other.poster ? <img alt="" src={other.poster} /> : null}
										</AspectRatio>
									</VStack>
								);
							})}
						</HStack>
					) : null}
				</HStack>
			</Card>
		</MediaTheme>
	);
}
