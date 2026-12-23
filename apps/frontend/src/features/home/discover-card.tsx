"use client";

import { Badge } from "@astryxdesign/core/Badge";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { CalendarDays } from "lucide-react";

import { useLocale } from "#/shared/i18n/locale-provider";
import { TitleCard, type TitleCardStatus } from "#/shared/ui/title-card";

import { type DiscoverItem, formatReleaseDay } from "./home-view";

/** The shared TitleCard plus the release day for titles that aren't out yet. */
export function DiscoverCard({
	item,
	status,
	showsDate,
}: {
	item: DiscoverItem;
	status?: TitleCardStatus;
	showsDate: boolean;
}) {
	const { bcp47 } = useLocale();
	const day =
		showsDate && item.releaseDate
			? formatReleaseDay(item.releaseDate, bcp47)
			: null;

	return (
		<VStack className="relative shrink-0">
			<TitleCard item={item} status={status} />
			{day ? (
				<HStack
					className="pointer-events-none absolute inset-x-0 top-0"
					padding={2}
				>
					{/* The badge fill is translucent; the backing keeps it readable on any poster. */}
					<HStack className="rounded-full bg-body">
						<Badge
							icon={<Icon icon={CalendarDays} size="xsm" />}
							label={day}
							variant="neutral"
						/>
					</HStack>
				</HStack>
			) : null}
		</VStack>
	);
}
