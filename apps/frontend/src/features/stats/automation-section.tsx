"use client";

import { Grid } from "@astryxdesign/core/Grid";
import {
	MetadataList,
	MetadataListItem,
} from "@astryxdesign/core/MetadataList";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { trpc } from "#/shared/lib/trpc";

import { formatDuration, formatNumber, formatShare } from "./format";
import { ChartCard, CompactEmpty, QueryState, StatsGroup } from "./stats-parts";
import type { AutomationReport, WorkerReliability } from "./types";

const KNOWN_WORKERS = ["nightly-torrent-check", "watchlist-search"];

function WaitingCard({ report }: { report: AutomationReport }) {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const { waits, longestWaiting } = report;
	const isEmpty = report.fulfilled === 0 && report.waitingNow === 0;

	function withName(record: { name: string | null; seconds: number }) {
		const duration = formatDuration(record.seconds, bcp47);
		return record.name ? `${duration} · ${record.name}` : duration;
	}

	const items: [string, string | null][] = [
		[t("waiting.fulfilled"), formatNumber(report.fulfilled, bcp47)],
		[t("waiting.now"), formatNumber(report.waitingNow, bcp47)],
		[t("waiting.median"), waits && formatDuration(waits.medianSeconds, bcp47)],
		[t("waiting.fastest"), waits && withName(waits.fastest)],
		[t("waiting.slowest"), waits && withName(waits.slowest)],
		[t("waiting.longest"), longestWaiting && withName(longestWaiting)],
		[
			t("waiting.download"),
			report.medianDownloadSeconds === null
				? null
				: formatDuration(report.medianDownloadSeconds, bcp47),
		],
	];

	return (
		<ChartCard caption={t("waiting.caption")} title={t("waiting.title")}>
			{isEmpty ? (
				<CompactEmpty>{t("waiting.empty")}</CompactEmpty>
			) : (
				<MetadataList>
					{items.map(([label, value]) =>
						value === null ? null : (
							<MetadataListItem key={label} label={label}>
								<Text maxLines={2}>{value}</Text>
							</MetadataListItem>
						),
					)}
				</MetadataList>
			)}
		</ChartCard>
	);
}

function WorkerRow({ worker }: { worker: WorkerReliability }) {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const failed = worker.runs - worker.succeeded;
	const lastFailure = worker.recent.filter((run) => !run.succeeded).at(-1);
	const formatRun = (startedAt: string) =>
		new Date(startedAt).toLocaleString(bcp47, {
			day: "numeric",
			month: "short",
			hour: "2-digit",
			minute: "2-digit",
		});

	return (
		<VStack gap={2} width="100%">
			<HStack gap={3} hAlign="between" vAlign="end" wrap="wrap">
				<Text weight="semibold">
					{KNOWN_WORKERS.includes(worker.workerId)
						? t(`workers.names.${worker.workerId}`)
						: worker.workerId}
				</Text>
				<Text>
					{t("workers.succeeded", {
						share: formatShare(worker.succeeded / worker.runs, bcp47),
						count: worker.runs,
					})}
				</Text>
			</HStack>
			<HStack gap={1} vAlign="center" wrap="wrap">
				{worker.recent.map((run) => {
					const label = t(
						run.succeeded ? "workers.runOk" : "workers.runFailed",
						{
							when: formatRun(run.startedAt),
						},
					);
					return (
						<StatusDot
							icon={run.succeeded ? undefined : <X />}
							key={run.startedAt}
							label={label}
							tooltip={run.error ? `${label}: ${run.error}` : label}
							variant={run.succeeded ? "success" : "error"}
						/>
					);
				})}
			</HStack>
			<Text type="supporting">
				{[
					worker.averageSeconds !== null &&
						t("workers.average", {
							duration: formatDuration(worker.averageSeconds, bcp47),
						}),
					failed === 0
						? t("workers.noFailures")
						: t("workers.failures", { count: failed }),
					lastFailure &&
						t("workers.lastFailure", {
							when: formatRun(lastFailure.startedAt),
							error: lastFailure.error ?? t("workers.unknownError"),
						}),
				]
					.filter(Boolean)
					.join(" · ")}
			</Text>
		</VStack>
	);
}

function WorkersCard({ report }: { report: AutomationReport }) {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	return (
		<ChartCard caption={t("workers.caption")} title={t("workers.title")}>
			{report.workers.length === 0 ? (
				<CompactEmpty>{t("workers.empty")}</CompactEmpty>
			) : (
				<VStack gap={5} width="100%">
					{report.workers.map((worker) => (
						<WorkerRow key={worker.workerId} worker={worker} />
					))}
					{report.updatesFound > 0 ? (
						<Text>
							{t("workers.updatesFound", {
								count: report.updatesFound,
								formatted: formatNumber(report.updatesFound, bcp47),
							})}
						</Text>
					) : null}
				</VStack>
			)}
		</ChartCard>
	);
}

export function AutomationSection() {
	const { t } = useTranslation("stats");
	const query = useQuery(trpc.stats.automation.queryOptions());
	return (
		<StatsGroup title={t("automation.title")}>
			<QueryState query={query}>
				{(report) => (
					<Grid columns={{ minWidth: 320, max: 2 }} gap={3} width="100%">
						<WaitingCard report={report} />
						<WorkersCard report={report} />
					</Grid>
				)}
			</QueryState>
		</StatsGroup>
	);
}
