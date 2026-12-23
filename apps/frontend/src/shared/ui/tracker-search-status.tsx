"use client";

import { Button } from "@astryxdesign/core/Button";
import { Grid } from "@astryxdesign/core/Grid";
import { useAnnounce } from "@astryxdesign/core/hooks";
import { Icon } from "@astryxdesign/core/Icon";
import { Link } from "@astryxdesign/core/Link";
import { Popover } from "@astryxdesign/core/Popover";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import type { TrackerSearchState } from "#/shared/lib/trpc-subscription";
import type { TrackerSearch } from "#/shared/lib/use-tracker-search";

/**
 * How a live tracker search is going: how many trackers are still searching,
 * and what each one found or why it failed. Sits above the results, so it
 * keeps its height from the first tracker to the last: a failure's details
 * open in a popover.
 */
export function TrackerSearchStatus({
	search,
	freshCount = search.freshIds.size,
}: {
	search: Pick<
		TrackerSearch<unknown>,
		"phase" | "sources" | "pendingCount" | "freshIds" | "showFresh" | "retry"
	>;
	/** Held rows the page shows, when it folds some of `freshIds` away. */
	freshCount?: number;
}) {
	const { t } = useTranslation("common");
	const announce = useAnnounce({ hasReplace: true });
	const { phase, sources, pendingCount } = search;

	const found = sources.reduce(
		(sum, s) => sum + (s.status === "done" ? s.found : 0),
		0,
	);
	const failedCount = sources.filter((s) => s.status === "failed").length;
	const isAllFailed =
		phase === "done" && sources.length > 0 && failedCount === sources.length;
	const hasProblem = phase === "error" || sources.length === 0 || isAllFailed;
	const isActive =
		phase === "connecting" || phase === "searching" || phase === "reconnecting";

	const headline = (() => {
		switch (phase) {
			case "idle":
				return "";
			case "connecting":
				return t("trackerSearch.connecting");
			case "searching":
				return t("trackerSearch.searching", { count: pendingCount });
			case "reconnecting":
				return t("trackerSearch.reconnecting");
			case "error":
				return t("trackerSearch.broken");
			case "done":
				if (sources.length === 0) {
					return t("trackerSearch.noTrackers");
				}
				return isAllFailed
					? t("trackerSearch.allFailed")
					: t("trackerSearch.done", { count: found });
		}
	})();

	useEffect(() => {
		if (headline) {
			announce(headline);
		}
	}, [announce, headline]);

	if (phase === "idle") {
		return null;
	}

	return (
		<VStack gap={1} width="100%">
			<HStack className="min-h-8" gap={2} vAlign="center" width="100%">
				{isActive ? (
					<Spinner aria-label={headline} size="md" />
				) : (
					<Icon
						color={hasProblem ? "warning" : "success"}
						icon={hasProblem ? "warning" : "check"}
						size="sm"
					/>
				)}
				<StackItem size="fill">
					<Text hasTabularNumbers maxLines={2} type="label">
						{headline}
					</Text>
				</StackItem>
				<StatusAction
					failedCount={failedCount}
					freshCount={freshCount}
					search={search}
				/>
			</HStack>
			{sources.length > 0 ? (
				<Grid columnGap={4} columns={{ minWidth: 240 }} gap={1}>
					{sources.map((source) => (
						<SourceStatus
							key={source.source}
							isConnectionLost={phase === "reconnecting"}
							onRetry={phase === "done" ? search.retry : undefined}
							state={source}
						/>
					))}
				</Grid>
			) : null}
		</VStack>
	);
}

/** The one thing worth doing now, if any. */
function StatusAction({
	search,
	freshCount,
	failedCount,
}: {
	search: Pick<
		TrackerSearch<unknown>,
		"phase" | "sources" | "showFresh" | "retry"
	>;
	freshCount: number;
	failedCount: number;
}) {
	const { t } = useTranslation("common");
	const navigate = useNavigate();

	if (freshCount > 0) {
		return (
			<Button
				label={t("trackerSearch.showFresh", { count: freshCount })}
				onClick={search.showFresh}
				size="sm"
				variant="secondary"
			/>
		);
	}
	if (search.phase === "done" && search.sources.length === 0) {
		return (
			<Button
				label={t("openSettings")}
				onClick={() => void navigate({ to: "/settings/trackers" })}
				size="sm"
				variant="secondary"
			/>
		);
	}
	if (
		search.phase === "error" ||
		(search.phase === "done" && failedCount > 0)
	) {
		return (
			<Button
				label={t("trackerSearch.retry")}
				onClick={search.retry}
				size="sm"
				variant="secondary"
			/>
		);
	}
	return null;
}

function SourceStatus({
	state,
	isConnectionLost,
	onRetry,
}: {
	state: TrackerSearchState;
	isConnectionLost: boolean;
	onRetry: (() => void) | undefined;
}) {
	const { t } = useTranslation("common");
	const name = t(`trackerSource.${state.source}`);

	switch (state.status) {
		case "searching": {
			const label = isConnectionLost
				? t("trackerSearch.sourceWaiting")
				: t("trackerSearch.sourceSearching");
			return (
				<HStack gap={2} vAlign="center">
					<StatusDot
						isPulsing={!isConnectionLost}
						label={label}
						variant={isConnectionLost ? "neutral" : "accent"}
					/>
					<Text type="supporting">
						{name} · {label}
					</Text>
				</HStack>
			);
		}
		case "done": {
			const label =
				state.found > 0
					? t("trackerSearch.found", { count: state.found })
					: t("trackerSearch.nothingFound");
			return (
				<HStack gap={2} vAlign="center">
					<StatusDot
						label={label}
						variant={state.found > 0 ? "success" : "neutral"}
					/>
					<Text hasTabularNumbers type="supporting">
						{name} · {label}
					</Text>
				</HStack>
			);
		}
		case "failed": {
			const reason = t(`trackerSearch.failed.${state.code}`);
			return (
				<HStack gap={2} vAlign="center">
					<StatusDot label={reason} variant="error" />
					<Popover
						closeButtonLabel={t("trackerSearch.closeDetails")}
						content={<FailureDetails onRetry={onRetry} state={state} />}
						label={name}
						width={320}
					>
						<Link
							hasUnderline
							label={t("trackerSearch.whyFailed", { tracker: name, reason })}
							type="supporting"
						>
							{name} · {reason}
						</Link>
					</Popover>
				</HStack>
			);
		}
	}
}

function FailureDetails({
	state,
	onRetry,
}: {
	state: Extract<TrackerSearchState, { status: "failed" }>;
	onRetry: (() => void) | undefined;
}) {
	const { t } = useTranslation("common");
	const navigate = useNavigate();

	return (
		<VStack gap={3}>
			<Text>{t(`trackerError.${state.code}`)}</Text>
			<Text maxLines={3} type="supporting">
				{state.message}
			</Text>
			<HStack gap={2}>
				{onRetry ? (
					<Button
						label={t("trackerSearch.retry")}
						onClick={onRetry}
						size="sm"
						variant="secondary"
					/>
				) : null}
				<Button
					label={t("openSettings")}
					onClick={() =>
						void navigate({
							to: "/settings/trackers/$tracker",
							params: { tracker: state.source },
						})
					}
					size="sm"
					variant="ghost"
				/>
			</HStack>
		</VStack>
	);
}
