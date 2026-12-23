"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Carousel } from "@astryxdesign/core/Carousel";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import { VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { RefreshCw, SlidersHorizontal } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatDay, formatRelativeTime } from "#/shared/lib/relative-time";

import { Poster } from "./poster";
import type { WatchlistActions } from "./use-watchlist-actions";
import {
	attentionEntries,
	type AttentionReason,
	eventDisplay,
	recentFinds,
	upcomingEntries,
	type UpcomingEntry,
	type WatchlistItem,
	type WatchlistOverview,
} from "./watchlist-view";

const UPCOMING_LIMIT = 12;
const LIST_LIMIT = 5;
const POSTER_WIDTH = 32;

type OpenItem = (item: WatchlistItem) => void;

function UpcomingCard({
	entry,
	onOpen,
}: {
	entry: UpcomingEntry;
	onOpen: OpenItem;
}) {
	const { t } = useTranslation("watchlist");
	const { bcp47 } = useLocale();
	const { item, date, what } = entry;
	const name = item.name ?? t("untitled");
	return (
		<ClickableCard
			className="w-36 shrink-0"
			elevation="low"
			label={name}
			onClick={() => onOpen(item)}
			padding={2}
		>
			<VStack gap={2} width="100%">
				<Poster src={item.poster} width="100%" />
				<VStack gap={0.5} width="100%">
					<Text color="accent" display="block" maxLines={1} type="label">
						{formatDay(date, new Date(), bcp47)}
					</Text>
					<Text display="block" maxLines={1} type="body">
						{name}
					</Text>
					<Text display="block" maxLines={1} type="supporting">
						{what.kind === "episode"
							? t("soon.episode", {
									season: what.season,
									episode: what.episode,
								})
							: t(`soon.${what.kind}`)}
					</Text>
				</VStack>
			</VStack>
		</ClickableCard>
	);
}

/** «Скоро»: dated episodes and film releases, the nearest first. */
export function UpcomingStrip({
	items,
	onOpen,
}: {
	items: WatchlistItem[];
	onOpen: OpenItem;
}) {
	const { t } = useTranslation("watchlist");
	const entries = upcomingEntries(items, new Date()).slice(0, UPCOMING_LIMIT);
	if (entries.length === 0) return null;
	return (
		<VStack gap={3} width="100%">
			<Heading level={2}>{t("soon.heading")}</Heading>
			<Carousel gap={3} hasSnap label={t("soon.heading")}>
				{entries.map((entry) => (
					<UpcomingCard entry={entry} key={entry.item.id} onOpen={onOpen} />
				))}
			</Carousel>
		</VStack>
	);
}

/** What the person can do about a stuck watch in one tap. */
function AttentionAction({
	item,
	reason,
	actions,
	onChooseRelease,
}: {
	item: WatchlistItem;
	reason: AttentionReason;
	actions: WatchlistActions;
	onChooseRelease: OpenItem;
}) {
	const { t } = useTranslation("watchlist");
	// On a phone the words would leave no room for the reason itself.
	const { isMobile } = useAppShellMobile();
	switch (reason) {
		case "rules-too-strict":
			return (
				<Button
					icon={<Icon icon={SlidersHorizontal} size="sm" />}
					isIconOnly={isMobile}
					label={t("attention.changeRules")}
					onClick={() => onChooseRelease(item)}
					size="sm"
					variant="secondary"
				/>
			);
		case "trackers-down":
		case "add-failed":
		case "check-failed":
			// A downloading film has nothing to check: its transfer speaks for itself.
			return item.watch === "downloading" ? null : (
				<Button
					icon={<Icon icon={RefreshCw} size="sm" />}
					isDisabled={actions.isPending}
					isIconOnly={isMobile}
					label={t("attention.retry")}
					onClick={() => actions.check(item)}
					size="sm"
					variant="secondary"
				/>
			);
		default:
			return null;
	}
}

function HighlightCard({
	heading,
	children,
}: {
	heading: string;
	children: ReactNode;
}) {
	return (
		<Card elevation="low" padding={4} width="100%">
			<VStack gap={2} width="100%">
				<Heading level={2}>{heading}</Heading>
				<List hasDividers>{children}</List>
			</VStack>
		</Card>
	);
}

/** «Застряло» and «Недавно нашлось» side by side; an empty one gives its place away. */
export function Highlights({
	overview,
	actions,
	onOpen,
	onChooseRelease,
}: {
	overview: WatchlistOverview;
	actions: WatchlistActions;
	onOpen: OpenItem;
	onChooseRelease: OpenItem;
}) {
	const { t } = useTranslation("watchlist");
	const { bcp47 } = useLocale();
	const now = new Date();
	const stuck = attentionEntries(overview.items, now);
	const finds = recentFinds(overview.news, now, LIST_LIMIT);
	if (stuck.length === 0 && finds.length === 0) return null;

	const openTitle = (titleId: string) => {
		const item = overview.items.find((entry) => entry.titleId === titleId);
		if (item) onOpen(item);
		else actions.openTitle(titleId);
	};

	return (
		<Grid
			align="start"
			columns={{ minWidth: 320, max: 2, repeat: "fit" }}
			gap={4}
			width="100%"
		>
			{stuck.length > 0 ? (
				<HighlightCard heading={t("attention.heading")}>
					{stuck.map(({ item, reason }) => (
						<ListItem
							description={
								<Text type="supporting">
									{t(`attention.${reason}`, { error: item.lastError })}
								</Text>
							}
							endContent={
								<AttentionAction
									actions={actions}
									item={item}
									onChooseRelease={onChooseRelease}
									reason={reason}
								/>
							}
							key={item.id}
							label={item.name ?? t("untitled")}
							onClick={() => onOpen(item)}
							startContent={<Poster src={item.poster} width={POSTER_WIDTH} />}
						/>
					))}
				</HighlightCard>
			) : null}
			{finds.length > 0 ? (
				<HighlightCard heading={t("news.heading")}>
					{finds.map((event) => {
						const { text, variant } = eventDisplay(event, t);
						return (
							<ListItem
								description={
									<Text type="supporting">
										{`${text} · ${formatRelativeTime(event.createdAt, now, bcp47)}`}
									</Text>
								}
								endContent={<StatusDot label={text} variant={variant} />}
								key={event.id}
								label={event.name ?? t("untitled")}
								onClick={() => openTitle(event.titleId)}
								startContent={
									<Poster src={event.poster} width={POSTER_WIDTH} />
								}
							/>
						);
					})}
				</HighlightCard>
			) : null}
		</Grid>
	);
}
