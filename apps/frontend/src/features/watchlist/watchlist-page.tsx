"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { List } from "@astryxdesign/core/List";
import { Section } from "@astryxdesign/core/Section";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatRelativeTime } from "#/shared/lib/relative-time";
import { trpc } from "#/shared/lib/trpc";
import { describeRules } from "#/shared/lib/wanted-release";
import { RuleTokens } from "#/shared/ui/rule-tokens";
import { WantedReleaseDialog } from "#/shared/ui/wanted-release-dialog";

import {
	useWatchlistActions,
	type WatchlistActions,
} from "./use-watchlist-actions";
import { WatchDetailsDialog } from "./watch-details-dialog";
import { Highlights, UpcomingStrip } from "./watchlist-highlights";
import { WatchlistRow } from "./watchlist-row";
import {
	ACTIVE_STAGES,
	type ActiveStage,
	groupByStage,
	hasActiveDownload,
	type WatchlistItem,
	type WatchlistOverview,
} from "./watchlist-view";

type StageFilter = "all" | ActiveStage;

const POLL_MS = 5_000;

function isStageFilter(value: string): value is StageFilter {
	return (
		value === "all" || (ACTIVE_STAGES as readonly string[]).includes(value)
	);
}

export function WatchlistPage() {
	const { t } = useTranslation("watchlist");
	// Ids, not items: the dialogs show the fresh row after every refetch.
	const [openId, setOpenId] = useState<string | null>(null);
	const [releaseId, setReleaseId] = useState<string | null>(null);

	const query = useQuery({
		...trpc.title.watchlistOverview.queryOptions(),
		refetchInterval: (current) =>
			hasActiveDownload(current.state.data?.items ?? []) ? POLL_MS : false,
	});
	const overview = query.data;
	const find = (id: string | null) =>
		overview?.items.find((item) => item.id === id) ?? null;

	const open = (item: WatchlistItem) => setOpenId(item.id);
	const chooseRelease = (item: WatchlistItem) => {
		setOpenId(null);
		setReleaseId(item.id);
	};
	const actions = useWatchlistActions({ onChooseRelease: chooseRelease });
	const releaseItem = find(releaseId);

	return (
		<Section padding={4} variant="transparent">
			<VStack gap={6} width="100%">
				<PageHeader overview={overview} />

				{query.isLoading ? <Spinner label={t("loading")} /> : null}

				{query.isError && !overview ? (
					<EmptyState
						description={query.error.message}
						title={t("loadFailed")}
					/>
				) : null}

				{overview && overview.items.length === 0 ? (
					<EmptyState description={t("emptyHint")} title={t("empty")} />
				) : null}

				{overview && overview.items.length > 0 ? (
					<>
						<UpcomingStrip items={overview.items} onOpen={open} />
						<Highlights
							actions={actions}
							onChooseRelease={chooseRelease}
							onOpen={open}
							overview={overview}
						/>
						<WatchLists actions={actions} onOpen={open} overview={overview} />
					</>
				) : null}
			</VStack>

			{overview ? (
				<WatchDetailsDialog
					actions={actions}
					item={find(openId)}
					onChooseRelease={chooseRelease}
					onClose={() => setOpenId(null)}
					rules={overview.rules}
				/>
			) : null}
			{overview && releaseItem ? (
				<WantedReleaseDialog
					isAgain={releaseItem.watch === "completed"}
					isOpen
					isPending={actions.isPending}
					name={releaseItem.name ?? t("untitled")}
					onOpenChange={() => setReleaseId(null)}
					onSubmit={(wanted) =>
						void actions.submitWanted(releaseItem, wanted).then((isSaved) => {
							if (isSaved) setReleaseId(null);
						})
					}
					rules={overview.rules}
					submitLabel={
						releaseItem.watch === "completed"
							? t("wanted.wait")
							: t("wanted.save")
					}
					wanted={releaseItem.wanted}
				/>
			) : null}
		</Section>
	);
}

/** Title, what is going on in one line, and the rules every search starts from. */
function PageHeader({ overview }: { overview: WatchlistOverview | undefined }) {
	const { t } = useTranslation("watchlist");
	const { bcp47 } = useLocale();
	const navigate = useNavigate();
	const now = new Date();
	const groups = groupByStage(overview?.items ?? []);
	const time = (iso: string) => formatRelativeTime(iso, now, bcp47);

	const summary = overview
		? [
				groups.waiting.length > 0
					? `${t("summary.waiting", { count: groups.waiting.length })}, ${t("summary.nextSearch", { time: time(overview.nextWaitingCheckAt) })}`
					: null,
				groups.tracking.length > 0
					? `${t("summary.tracking", { count: groups.tracking.length })}, ${t("summary.nextNightly", { time: time(overview.nextNightlyCheckAt) })}`
					: null,
				groups.downloading.length > 0
					? t("summary.downloading", { count: groups.downloading.length })
					: null,
			].filter((part) => part !== null)
		: [];

	return (
		<VStack gap={2} width="100%">
			<HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
				<Heading level={1}>{t("heading")}</Heading>
				<Button
					icon={<Icon icon={SlidersHorizontal} size="sm" />}
					label={t("generalRules")}
					onClick={() => void navigate({ to: "/settings/watchlist" })}
					size="sm"
					variant="secondary"
				/>
			</HStack>
			{summary.length > 0 ? (
				<Text color="secondary" display="block" type="body">
					{summary.join(" · ")}
				</Text>
			) : null}
			{overview ? (
				<RuleTokens labels={describeRules(overview.rules, null, t)} />
			) : null}
		</VStack>
	);
}

function WatchLists({
	overview,
	actions,
	onOpen,
}: {
	overview: WatchlistOverview;
	actions: WatchlistActions;
	onOpen: (item: WatchlistItem) => void;
}) {
	const { t } = useTranslation("watchlist");
	const { isMobile } = useAppShellMobile();
	const [filter, setFilter] = useState<StageFilter>("all");
	const groups = groupByStage(overview.items);
	const active = ACTIVE_STAGES.reduce(
		(sum, stage) => sum + groups[stage].length,
		0,
	);
	const visible = ACTIVE_STAGES.filter(
		(stage) =>
			(filter === "all" || filter === stage) && groups[stage].length > 0,
	);
	const rows = (items: WatchlistItem[]) =>
		items.map((item) => (
			<WatchlistRow
				actions={actions}
				item={item}
				key={item.id}
				onOpen={onOpen}
				rules={overview.rules}
			/>
		));

	return (
		<>
			{active > 0 ? (
				<VStack gap={4} width="100%">
					<HStack isScrollable width="100%">
						<TabList
							aria-label={t("filter.label")}
							onChange={(value) => {
								if (isStageFilter(value)) setFilter(value);
							}}
							size={isMobile ? "sm" : "md"}
							value={filter}
						>
							<Tab
								endContent={<Badge label={String(active)} variant="neutral" />}
								label={t("filter.all")}
								value="all"
							/>
							{ACTIVE_STAGES.map((stage) => (
								<Tab
									endContent={
										// Zeros push the last tab off a phone's screen.
										isMobile && groups[stage].length === 0 ? null : (
											<Badge
												label={String(groups[stage].length)}
												variant="neutral"
											/>
										)
									}
									key={stage}
									label={t(`stage.${stage}`)}
									value={stage}
								/>
							))}
						</TabList>
					</HStack>
					{visible.length === 0 ? (
						<EmptyState title={t("emptyFilter")} />
					) : (
						visible.map((stage) => (
							<Card elevation="low" key={stage} padding={4} width="100%">
								<VStack gap={2} width="100%">
									<Heading level={2}>{t(`stage.${stage}`)}</Heading>
									<List hasDividers>{rows(groups[stage])}</List>
								</VStack>
							</Card>
						))
					)}
				</VStack>
			) : null}
			{groups.completed.length > 0 ? (
				<Card elevation="low" padding={4} width="100%">
					<Collapsible
						defaultIsOpen={active === 0}
						trigger={
							<VStack gap={0.5}>
								<HStack gap={2} vAlign="center">
									<Heading level={2}>{t("completed.heading")}</Heading>
									<Badge
										label={String(groups.completed.length)}
										variant="neutral"
									/>
								</HStack>
								<Text type="supporting">{t("completed.hint")}</Text>
							</VStack>
						}
					>
						<List hasDividers>{rows(groups.completed)}</List>
					</Collapsible>
				</Card>
			) : null}
		</>
	);
}
