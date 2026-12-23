"use client";

import { Button } from "@astryxdesign/core/Button";
import { ListItem } from "@astryxdesign/core/List";
import { MoreMenu } from "@astryxdesign/core/MoreMenu";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import type { Translate } from "#/shared/i18n/translate";
import { formatEta, formatProgress, formatSpeed } from "#/shared/lib/format";
import { formatRelativeTime } from "#/shared/lib/relative-time";
import { describeRules, type GeneralRules } from "#/shared/lib/wanted-release";
import { RuleTokens } from "#/shared/ui/rule-tokens";

import { Poster } from "./poster";
import type { WatchlistActions } from "./use-watchlist-actions";
import {
	calendarNote,
	stageOf,
	waitingStatus,
	waitingStatusDisplay,
	type WatchlistItem,
} from "./watchlist-view";

const POSTER_WIDTH = 48;

export function metaLine(item: WatchlistItem, t: Translate): string {
	return [
		item.kind ? t(`kind.${item.kind}`) : null,
		item.year,
		item.kind === "tv" && item.season !== null
			? t("season", { season: item.season })
			: null,
	]
		.filter((part) => part !== null)
		.join(" · ");
}

/** Status dot + text on one line: the dot never wraps away, long text wraps beside it. */
export function DotLine({
	dot,
	children,
}: {
	dot: ReactNode;
	children: ReactNode;
}) {
	return (
		<HStack gap={2} vAlign="center" width="100%" wrap="nowrap">
			<StackItem className="shrink-0">{dot}</StackItem>
			<StackItem className="min-w-0" size="fill">
				{children}
			</StackItem>
		</HStack>
	);
}

export function DownloadProgress({ item }: { item: WatchlistItem }) {
	const { t } = useTranslation("watchlist");
	const { bcp47 } = useLocale();
	const { transfer } = item;
	if (!transfer) return null;
	return (
		<VStack gap={1} width="100%">
			<ProgressBar
				formatValueLabel={() => formatProgress(transfer.progress)}
				hasValueLabel
				isLabelHidden
				label={t("progressAria", { name: item.name ?? t("untitled") })}
				max={100}
				value={Math.round(transfer.progress * 100)}
			/>
			<Text hasTabularNumbers type="supporting">
				{[
					formatSpeed(transfer.downloadSpeed),
					formatEta(transfer.etaSeconds, bcp47),
				].join(" · ")}
			</Text>
		</VStack>
	);
}

function StatusLines({
	item,
	rules,
	isChecking,
}: {
	item: WatchlistItem;
	rules: GeneralRules;
	isChecking: boolean;
}) {
	const { t } = useTranslation("watchlist");
	const { bcp47 } = useLocale();
	const now = new Date();
	const stage = stageOf(item);
	const calendar = calendarNote(item, t, { now, bcp47 });
	const ago = (iso: string) => formatRelativeTime(iso, now, bcp47);

	if (stage === "waiting") {
		const { text, variant } = isChecking
			? { text: t("searching"), variant: "accent" as const }
			: waitingStatusDisplay(waitingStatus(item), t);
		return (
			<>
				{/* The general rules stand once in the page header. */}
				{item.wanted ? (
					<RuleTokens labels={describeRules(rules, item.wanted, t)} />
				) : null}
				<DotLine
					dot={
						<StatusDot isPulsing={isChecking} label={text} variant={variant} />
					}
				>
					<Text type="supporting">
						{[
							text,
							item.lastCheckedAt && !isChecking
								? t("checkedAt", { time: ago(item.lastCheckedAt) })
								: null,
						]
							.filter((part) => part !== null)
							.join(" · ")}
					</Text>
				</DotLine>
				{calendar ? <Text type="supporting">{calendar}</Text> : null}
			</>
		);
	}

	if (stage === "completed") {
		return item.lastChangedAt ? (
			<Text type="supporting">
				{t(item.completedBy === "user" ? "completed.user" : "completed.auto", {
					time: ago(item.lastChangedAt),
				})}
			</Text>
		) : null;
	}

	const tracking = [
		item.watch === "paused" ? t("menu.pause") : null,
		item.episodes ? t("tracking.episodes", item.episodes) : null,
		calendar,
		stage === "tracking" && !item.episodes && !calendar && item.lastChangedAt
			? t("changedAt", { time: ago(item.lastChangedAt) })
			: null,
	].filter((part) => part !== null);
	return (
		<>
			{stage === "downloading" ? (
				<>
					{item.releaseTitle ? (
						<Text maxLines={1} type="supporting">
							{item.releaseTitle}
						</Text>
					) : null}
					<DownloadProgress item={item} />
				</>
			) : null}
			{tracking.length > 0 ? (
				<Text hasTabularNumbers type="supporting">
					{tracking.join(" · ")}
				</Text>
			) : null}
		</>
	);
}

export function WatchlistRow({
	item,
	rules,
	actions,
	onOpen,
}: {
	item: WatchlistItem;
	rules: GeneralRules;
	actions: WatchlistActions;
	onOpen: (item: WatchlistItem) => void;
}) {
	const { t } = useTranslation("watchlist");
	const meta = metaLine(item, t);
	return (
		<ListItem
			description={
				<VStack gap={1} width="100%">
					{meta ? <Text type="supporting">{meta}</Text> : null}
					<StatusLines
						isChecking={actions.checkingId === item.id}
						item={item}
						rules={rules}
					/>
				</VStack>
			}
			endContent={
				<HStack gap={1} vAlign="center">
					{item.watch === "completed" ? (
						<Button
							isDisabled={actions.isPending}
							label={t("completed.restore")}
							onClick={() => actions.bringBack(item)}
							size="sm"
							variant="secondary"
						/>
					) : null}
					<MoreMenu
						items={actions.menuFor(item)}
						label={t("menu.label")}
						presentation="adaptive"
						size="sm"
					/>
				</HStack>
			}
			label={
				<Text maxLines={2} type="inherit">
					{item.name ?? t("untitled")}
				</Text>
			}
			onClick={() => onOpen(item)}
			startContent={<Poster src={item.poster} width={POSTER_WIDTH} />}
		/>
	);
}
