"use client";

import { Badge } from "@astryxdesign/core/Badge";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { CalendarDays, Check, Download, Eye, Hourglass } from "lucide-react";
import type { ComponentType, SVGProps } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { TitleCard } from "#/shared/ui/title-card";

import {
	type DiscoverItem,
	formatReleaseDay,
	type TitleMark,
} from "./home-view";

const MARK: Record<
	TitleMark,
	{
		variant: "success" | "info" | "purple" | "warning";
		icon: ComponentType<SVGProps<SVGSVGElement>>;
	}
> = {
	downloaded: { variant: "success", icon: Check },
	downloading: { variant: "info", icon: Download },
	tracking: { variant: "purple", icon: Eye },
	waiting: { variant: "warning", icon: Hourglass },
};

/** "Скачано", "Качается", "Слежу" or "Жду" — what the user already did with a Title. */
export function TitleMarkBadge({ mark }: { mark: TitleMark }) {
	const { t } = useTranslation("home");
	const { variant, icon } = MARK[mark];
	return (
		<Badge
			icon={<Icon icon={icon} size="xsm" />}
			label={t(`marks.${mark}`)}
			variant={variant}
		/>
	);
}

/** The shared TitleCard plus what Home knows about it: the user's mark and the release day. */
export function DiscoverCard({
	item,
	mark,
	showsDate,
}: {
	item: DiscoverItem;
	mark?: TitleMark;
	showsDate: boolean;
}) {
	const { bcp47 } = useLocale();
	const day =
		showsDate && item.releaseDate
			? formatReleaseDay(item.releaseDate, bcp47)
			: null;

	return (
		<VStack className="relative shrink-0">
			<TitleCard item={item} />
			{mark || day ? (
				<HStack
					className="pointer-events-none absolute inset-x-0 top-0"
					gap={1}
					padding={2}
					wrap="wrap"
				>
					{/* Badge fills are translucent; the backing keeps them readable on any poster. */}
					{day ? (
						<HStack className="rounded-full bg-body">
							<Badge
								icon={<Icon icon={CalendarDays} size="xsm" />}
								label={day}
								variant="neutral"
							/>
						</HStack>
					) : null}
					{mark ? (
						<HStack className="rounded-full bg-body">
							<TitleMarkBadge mark={mark} />
						</HStack>
					) : null}
				</HStack>
			) : null}
		</VStack>
	);
}
