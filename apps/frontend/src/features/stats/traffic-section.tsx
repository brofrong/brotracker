"use client";

import { DateRangeInput } from "@astryxdesign/core/DateRangeInput";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
import {
	SegmentedControl,
	SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowDownToLine, ArrowUpFromLine, Clock, Scale } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatBytes, formatSpeed } from "#/shared/lib/format";
import { trpc } from "#/shared/lib/trpc";

import {
	formatChange,
	formatDay,
	formatHour,
	formatMoment,
	formatRatio,
} from "./format";
import { HourHeatmap } from "./hour-heatmap";
import {
	localToday,
	type Period,
	PERIOD_PRESETS,
	type PeriodPreset,
	periodRange,
	timezone,
} from "./period";
import { chartColors, QueryState, StatsGroup, StatTile } from "./stats-parts";
import { RatioChart, SpeedChart, TrafficChart } from "./traffic-charts";
import { TrafficTable } from "./traffic-table";
import type { TrafficReport } from "./types";

function PeriodControl({
	period,
	report,
	onChange,
}: {
	period: Period;
	report: TrafficReport | undefined;
	onChange: (period: Period) => void;
}) {
	const { t } = useTranslation("stats");
	const today = localToday();
	const range = periodRange(period, today);
	const from = range.from ?? report?.from ?? today;

	return (
		<HStack gap={2} vAlign="center" wrap="wrap">
			<SegmentedControl
				label={t("period.label")}
				onChange={(value) =>
					onChange({ kind: "preset", preset: value as PeriodPreset })
				}
				size="sm"
				value={period.kind === "preset" ? period.preset : ""}
			>
				{PERIOD_PRESETS.map((preset) => (
					<SegmentedControlItem
						key={preset}
						label={t(`period.presets.${preset}`)}
						value={preset}
					/>
				))}
			</SegmentedControl>
			<DateRangeInput
				hasClear={false}
				isLabelHidden
				label={t("period.custom")}
				max={today}
				onChange={(next) => {
					if (next) {
						onChange({ kind: "custom", from: next.start, to: next.end });
					}
				}}
				size="sm"
				value={{
					start: from as typeof today,
					end: (range.to ?? today) as typeof today,
				}}
				weekStartsOn="mon"
			/>
		</HStack>
	);
}

function TrafficTiles({
	report,
	isAllTime,
}: {
	report: TrafficReport;
	isAllTime: boolean;
}) {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const { totals, previous, allTime, busiestHour } = report;

	function amountHints(direction: "downloadedBytes" | "uploadedBytes") {
		const change =
			totals && previous && !isAllTime
				? formatChange(totals[direction], previous[direction], bcp47)
				: null;
		return [
			change && t("traffic.change", { change }),
			allTime &&
				!isAllTime &&
				t("traffic.allTime", { value: formatBytes(allTime[direction]) }),
			isAllTime &&
				report.recordedSince &&
				t("since", { date: formatDay(report.recordedSince, bcp47) }),
		].map((hint) => hint || null);
	}

	const none = t("noData");
	return (
		<Grid columns={{ minWidth: 150, max: 4 }} gap={3} width="100%">
			<StatTile
				hints={amountHints("uploadedBytes")}
				icon={ArrowUpFromLine}
				label={t("traffic.uploaded")}
				value={totals ? formatBytes(totals.uploadedBytes) : none}
			/>
			<StatTile
				hints={amountHints("downloadedBytes")}
				icon={ArrowDownToLine}
				label={t("traffic.downloaded")}
				value={totals ? formatBytes(totals.downloadedBytes) : none}
			/>
			<StatTile
				hints={[
					t("traffic.ratioHint"),
					allTime?.ratio != null && !isAllTime
						? t("traffic.allTime", {
								value: formatRatio(allTime.ratio, bcp47),
							})
						: null,
				]}
				icon={Scale}
				label={t("traffic.ratio")}
				value={totals?.ratio != null ? formatRatio(totals.ratio, bcp47) : none}
			/>
			<StatTile
				hints={
					busiestHour
						? [
								t("traffic.busiestHourHint", {
									speed: formatSpeed(busiestHour.averageSpeed),
								}),
							]
						: []
				}
				icon={Clock}
				label={t("traffic.busiestHour")}
				value={busiestHour ? formatHour(busiestHour.hour) : none}
			/>
		</Grid>
	);
}

function TrafficReportView({
	report,
	isAllTime,
}: {
	report: TrafficReport;
	isAllTime: boolean;
}) {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const { unassigned, hourlySince, buckets } = report;

	const hasData =
		report.totals !== null ||
		report.hours.length > 0 ||
		buckets.some((bucket) => bucket.downloadSpeed || bucket.uploadSpeed);
	if (!hasData) {
		return (
			<EmptyState
				description={t("traffic.emptyDescription")}
				headingLevel={3}
				title={t("traffic.emptyTitle")}
			/>
		);
	}

	const hourlySinceDay = hourlySince?.slice(0, 10);
	const notes = [
		unassigned.downloadedBytes + unassigned.uploadedBytes > 0 &&
			t("traffic.unassigned", {
				up: formatBytes(unassigned.uploadedBytes),
				down: formatBytes(unassigned.downloadedBytes),
			}),
		hourlySince &&
			hourlySinceDay &&
			hourlySinceDay > report.from &&
			t("traffic.hourlySince", { date: formatMoment(hourlySince, bcp47) }),
	].filter((note) => typeof note === "string");

	return (
		<VStack gap={3} width="100%">
			<TrafficTiles isAllTime={isAllTime} report={report} />
			<TrafficChart report={report} />
			<Grid columns={{ minWidth: 280, max: 3 }} gap={3} width="100%">
				<SpeedChart direction="upload" report={report} />
				<SpeedChart direction="download" report={report} />
				<RatioChart report={report} />
			</Grid>
			<Grid columns={{ minWidth: 320, max: 2 }} gap={3} width="100%">
				<HourHeatmap
					cells={report.hours}
					color={chartColors.upload}
					speedOf={(cell) => cell.uploadSpeed}
					title={t("hours.uploadTitle")}
				/>
				<HourHeatmap
					cells={report.hours}
					color={chartColors.download}
					speedOf={(cell) => cell.downloadSpeed}
					title={t("hours.downloadTitle")}
				/>
			</Grid>
			<TrafficTable buckets={buckets} />
			{notes.map((note) => (
				<Text key={note} type="supporting">
					{note}
				</Text>
			))}
		</VStack>
	);
}

export function TrafficSection() {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const [period, setPeriod] = useState<Period>({
		kind: "preset",
		preset: "30",
	});
	const query = useQuery(
		trpc.stats.traffic.queryOptions(
			{ ...periodRange(period, localToday()), timezone },
			{ placeholderData: keepPreviousData },
		),
	);
	const report = query.data;

	return (
		<StatsGroup
			actions={
				<PeriodControl onChange={setPeriod} period={period} report={report} />
			}
			caption={
				report
					? `${formatDay(report.from, bcp47)} – ${formatDay(report.to, bcp47)}`
					: undefined
			}
			title={t("traffic.title")}
		>
			<VStack
				className={
					query.isPlaceholderData
						? "opacity-60 transition-opacity"
						: "transition-opacity"
				}
				width="100%"
			>
				<QueryState query={query}>
					{(data) => (
						<TrafficReportView
							isAllTime={period.kind === "preset" && period.preset === "all"}
							report={data}
						/>
					)}
				</QueryState>
			</VStack>
		</StatsGroup>
	);
}
