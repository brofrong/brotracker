"use client";

import { Button } from "@astryxdesign/core/Button";
import { DialogHeader } from "@astryxdesign/core/Dialog";
import { Heading } from "@astryxdesign/core/Heading";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import {
	MetadataList,
	MetadataListItem,
} from "@astryxdesign/core/MetadataList";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatBytes } from "#/shared/lib/format";
import { formatRelativeTime } from "#/shared/lib/relative-time";
import { trpc } from "#/shared/lib/trpc";
import { describeRules, type GeneralRules } from "#/shared/lib/wanted-release";
import { AdaptiveDialog } from "#/shared/ui/adaptive-dialog";
import { RuleTokens } from "#/shared/ui/rule-tokens";

import type { WatchlistActions } from "./use-watchlist-actions";
import { DotLine, DownloadProgress, metaLine } from "./watchlist-row";
import {
	calendarNote,
	eventDisplay,
	nextCheckText,
	stageOf,
	waitingStatus,
	waitingStatusDisplay,
	type WatchlistItem,
} from "./watchlist-view";

type Props = {
	item: WatchlistItem | null;
	rules: GeneralRules;
	actions: WatchlistActions;
	onClose: () => void;
	onChooseRelease: (item: WatchlistItem) => void;
};

/** Everything known about one watch: rules, checks, what was turned down and the history. */
export function WatchDetailsDialog({ item, ...rest }: Props) {
	const { t } = useTranslation("watchlist");
	return (
		<AdaptiveDialog
			label={item?.name ?? t("untitled")}
			sheetHeight="tall"
			isOpen={item !== null}
			maxHeight="90dvh"
			onOpenChange={(open) => {
				if (!open) rest.onClose();
			}}
			width={640}
		>
			{item ? <WatchDetails item={item} {...rest} /> : null}
		</AdaptiveDialog>
	);
}

function WatchDetails({
	item,
	rules,
	actions,
	onClose,
	onChooseRelease,
}: Props & { item: WatchlistItem }) {
	const { t } = useTranslation("watchlist");
	const isFollowed = item.watch === "tracking" || item.watch === "paused";
	const canCheck = isFollowed || item.watch === "waiting";
	return (
		<Layout
			content={
				<LayoutContent>
					<VStack gap={5}>
						<Facts
							item={item}
							onChooseRelease={onChooseRelease}
							rules={rules}
						/>
						{item.watch === "waiting" ? <Findings item={item} /> : null}
						<History item={item} />
					</VStack>
				</LayoutContent>
			}
			footer={
				<LayoutFooter hasDivider>
					<HStack gap={2} hAlign="end" wrap="wrap">
						<Button
							className="me-auto"
							isDisabled={actions.isPending}
							label={actions.removeLabel(item)}
							onClick={() => actions.remove(item)}
							variant="ghost"
						/>
						{isFollowed ? (
							<Button
								isDisabled={actions.isPending}
								label={
									item.watch === "tracking" ? t("menu.pause") : t("menu.resume")
								}
								onClick={() => actions.togglePause(item)}
								variant="secondary"
							/>
						) : null}
						<Button
							label={t("details.open")}
							onClick={() => actions.openTitle(item.titleId)}
							variant="secondary"
						/>
						{item.nextSeason !== null ? (
							<Button
								isDisabled={actions.isPending}
								label={t("tracking.waitNext", { season: item.nextSeason })}
								onClick={() => actions.waitNextSeason(item)}
								variant="secondary"
							/>
						) : null}
						{canCheck ? (
							<Button
								isDisabled={actions.isPending}
								isLoading={actions.checkingId === item.id}
								label={t("menu.checkNow")}
								onClick={() => actions.check(item)}
								variant="primary"
							/>
						) : null}
						{item.watch === "completed" ? (
							<Button
								isDisabled={actions.isPending}
								label={t("completed.restore")}
								onClick={() => actions.bringBack(item)}
								variant="primary"
							/>
						) : null}
					</HStack>
				</LayoutFooter>
			}
			header={
				<DialogHeader
					onOpenChange={onClose}
					subtitle={[t(`stage.${stageOf(item)}`), metaLine(item, t)]
						.filter(Boolean)
						.join(" · ")}
					title={item.name ?? t("untitled")}
				/>
			}
		/>
	);
}

function Facts({
	item,
	rules,
	onChooseRelease,
}: {
	item: WatchlistItem;
	rules: GeneralRules;
	onChooseRelease: (item: WatchlistItem) => void;
}) {
	const { t } = useTranslation("watchlist");
	const { bcp47 } = useLocale();
	const now = new Date();
	const calendar = calendarNote(item, t, { now, bcp47 });
	const isWaiting = item.watch === "waiting";
	const status = isWaiting
		? waitingStatusDisplay(waitingStatus(item), t)
		: null;

	return (
		<VStack gap={4} width="100%">
			{isWaiting ? (
				<VStack gap={2} width="100%">
					<HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
						<Heading level={3}>
							{`${t("details.rules")}: ${t(item.wanted ? "details.rulesOwn" : "details.rulesGeneral")}`}
						</Heading>
						<Button
							label={t("details.edit")}
							onClick={() => onChooseRelease(item)}
							size="sm"
							variant="secondary"
						/>
					</HStack>
					<RuleTokens labels={describeRules(rules, item.wanted, t)} />
				</VStack>
			) : null}
			{stageOf(item) === "downloading" ? (
				<DownloadProgress item={item} />
			) : null}
			<MetadataList>
				{status ? (
					<MetadataListItem label={t("details.answer")}>
						<DotLine
							dot={<StatusDot label={status.text} variant={status.variant} />}
						>
							<Text type="body">{status.text}</Text>
						</DotLine>
					</MetadataListItem>
				) : null}
				{item.lastError && !isWaiting ? (
					<MetadataListItem label={t("details.error")}>
						{item.lastError}
					</MetadataListItem>
				) : null}
				<MetadataListItem label={t("details.lastCheck")}>
					{item.lastCheckedAt
						? formatRelativeTime(item.lastCheckedAt, now, bcp47)
						: t("details.never")}
				</MetadataListItem>
				<MetadataListItem label={t("details.nextCheck")}>
					{nextCheckText(item, t, { now, bcp47 })}
				</MetadataListItem>
				{item.releaseTitle ? (
					<MetadataListItem label={t("details.release")}>
						<Text type="body" wordBreak="break-word">
							{item.topicUrl ? (
								<Link href={item.topicUrl} isExternalLink>
									{item.releaseTitle}
								</Link>
							) : (
								item.releaseTitle
							)}
						</Text>
					</MetadataListItem>
				) : null}
				{item.episodes ? (
					<MetadataListItem label={t("details.progress")}>
						{t("episodes", item.episodes)}
					</MetadataListItem>
				) : null}
				{calendar ? (
					<MetadataListItem label={t("details.calendar")}>
						{calendar}
					</MetadataListItem>
				) : null}
			</MetadataList>
		</VStack>
	);
}

/** Releases of the Title the last search turned down, each with the rules it broke. */
function Findings({ item }: { item: WatchlistItem }) {
	const { t } = useTranslation("watchlist");
	const { findings } = item;
	if (!findings) return null;
	return (
		<VStack gap={2} width="100%">
			<Heading level={3}>{t("details.found")}</Heading>
			{findings.rejected.length > 0 ? (
				<List density="compact" hasDividers>
					{findings.rejected.map((release) => (
						<ListItem
							description={
								<VStack gap={1} width="100%">
									<Text hasTabularNumbers type="supporting">
										{[
											formatBytes(release.size),
											t("details.seeds", { count: release.seeds }),
										].join(" · ")}
									</Text>
									<HStack gap={1} wrap="wrap">
										{release.reasons.map((reason) => (
											<Token
												color="orange"
												key={reason}
												label={t(`reason.${reason}`)}
												size="sm"
											/>
										))}
									</HStack>
								</VStack>
							}
							href={release.topicUrl}
							key={release.topicUrl}
							label={
								<Text maxLines={2} type="inherit" wordBreak="break-word">
									{release.title}
								</Text>
							}
							rel="noreferrer"
							target="_blank"
						/>
					))}
				</List>
			) : (
				<Text type="supporting">{t("details.foundNone")}</Text>
			)}
			{findings.unrelated > 0 ? (
				<Text type="supporting">
					{t("details.unrelated", { count: findings.unrelated })}
				</Text>
			) : null}
		</VStack>
	);
}

function History({ item }: { item: WatchlistItem }) {
	const { t } = useTranslation("watchlist");
	const { bcp47 } = useLocale();
	const query = useQuery(
		trpc.title.watchlistHistory.queryOptions({ id: item.id }),
	);
	const now = new Date();
	return (
		<VStack gap={2} width="100%">
			<Heading level={3}>{t("details.history")}</Heading>
			{query.isLoading ? <Spinner label={t("loading")} /> : null}
			{query.isError ? (
				<Text type="supporting">{query.error.message}</Text>
			) : null}
			{query.data?.length === 0 ? (
				<Text type="supporting">{t("details.historyEmpty")}</Text>
			) : null}
			{query.data && query.data.length > 0 ? (
				<List density="compact">
					{query.data.map((event) => {
						const { text, detail, variant } = eventDisplay(event, t);
						return (
							<ListItem
								align="first-line"
								description={
									<Text type="supporting" wordBreak="break-word">
										{[formatRelativeTime(event.createdAt, now, bcp47), detail]
											.filter(Boolean)
											.join(" · ")}
									</Text>
								}
								key={event.id}
								label={
									<Text maxLines={3} type="inherit">
										{text}
									</Text>
								}
								startContent={<StatusDot label={text} variant={variant} />}
							/>
						);
					})}
				</List>
			) : null}
		</VStack>
	);
}
