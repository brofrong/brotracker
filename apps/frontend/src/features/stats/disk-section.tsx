"use client";

import { Grid } from "@astryxdesign/core/Grid";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
	Area,
	AreaChart,
	CartesianGrid,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatBytes } from "#/shared/lib/format";
import { trpc } from "#/shared/lib/trpc";

import { byteTicks, fillDays, formatByteTick, isIsolated } from "./chart-data";
import { formatDay, formatMoment, formatShare } from "./format";
import { timezone } from "./period";
import {
	axisTick,
	ChartCard,
	chartColors,
	chartMargin,
	ChartTooltip,
	CompactEmpty,
	QueryState,
	StatsGroup,
	Y_AXIS_WIDTH,
} from "./stats-parts";
import type { DiskReport } from "./types";

const WARNING_SHARE = 0.8;
const CRITICAL_SHARE = 0.95;

type DiskPoint = { date: string; freeBytes: number | null };

function DiskTooltip({
	active,
	payload,
}: {
	active?: boolean;
	payload?: readonly { payload?: DiskPoint }[];
}) {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const point = active ? payload?.[0]?.payload : undefined;
	if (!point) return null;
	return (
		<ChartTooltip
			note={point.freeBytes === null ? t("noRecords") : undefined}
			rows={
				point.freeBytes === null
					? []
					: [
							{
								color: chartColors.single,
								label: t("disk.free"),
								value: formatBytes(point.freeBytes),
							},
						]
			}
			title={formatDay(point.date, bcp47)}
		/>
	);
}

function FreeSpaceChart({ days }: { days: DiskReport["days"] }) {
	const { bcp47 } = useLocale();
	const points = fillDays(days);
	const values = points.map((point) => point.freeBytes);
	const ticks = byteTicks(Math.max(...values.map((value) => value ?? 0)));

	return (
		<ResponsiveContainer height={200} width="100%">
			<AreaChart accessibilityLayer data={points} margin={chartMargin}>
				<CartesianGrid stroke={chartColors.grid} vertical={false} />
				<XAxis
					axisLine={false}
					dataKey="date"
					interval="preserveStartEnd"
					minTickGap={24}
					tick={axisTick}
					tickFormatter={(date: string) =>
						formatDay(date, bcp47, { day: "numeric", month: "short" })
					}
					tickLine={false}
				/>
				<YAxis
					axisLine={false}
					domain={[0, ticks.at(-1) ?? 0]}
					tick={axisTick}
					tickFormatter={formatByteTick}
					tickLine={false}
					ticks={ticks}
					width={Y_AXIS_WIDTH}
				/>
				<Tooltip
					content={<DiskTooltip />}
					cursor={{ stroke: chartColors.reference }}
					isAnimationActive={false}
				/>
				<Area
					dataKey="freeBytes"
					dot={({ cx, cy, index }) =>
						isIsolated(values, index) ? (
							<circle
								cx={cx}
								cy={cy}
								fill={chartColors.single}
								key={index}
								r={4}
							/>
						) : (
							<g key={index} />
						)
					}
					fill={chartColors.single}
					fillOpacity={0.1}
					isAnimationActive={false}
					stroke={chartColors.single}
					strokeWidth={2}
					type="monotone"
				/>
			</AreaChart>
		</ResponsiveContainer>
	);
}

function DiskView({ disk }: { disk: DiskReport }) {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const { freeBytes, totalBytes, forecast } = disk;
	const used =
		freeBytes !== null && totalBytes !== null ? totalBytes - freeBytes : null;
	const usedShare = used !== null && totalBytes ? used / totalBytes : 0;

	return (
		<Grid columns={{ minWidth: 320, max: 2 }} gap={3} width="100%">
			<ChartCard title={t("disk.nowTitle")}>
				<VStack gap={4} width="100%">
					<VStack gap={1}>
						<Text size="2xl" weight="semibold">
							{freeBytes === null
								? t("noData")
								: t("disk.freeAmount", { value: formatBytes(freeBytes) })}
						</Text>
						{used !== null && totalBytes !== null ? (
							<ProgressBar
								formatValueLabel={() => formatShare(usedShare, bcp47)}
								hasValueLabel
								label={t("disk.used", {
									used: formatBytes(used),
									total: formatBytes(totalBytes),
								})}
								max={totalBytes}
								value={used}
								variant={
									usedShare >= CRITICAL_SHARE
										? "error"
										: usedShare >= WARNING_SHARE
											? "warning"
											: "accent"
								}
							/>
						) : null}
					</VStack>
					<VStack gap={1}>
						<Text weight="semibold">
							{forecast.kind === "fills"
								? t("disk.fills", {
										count: forecast.days,
										date: formatDay(forecast.date, bcp47),
									})
								: t(`disk.${forecast.kind}`)}
						</Text>
						<Text type="supporting">
							{forecast.kind === "fills"
								? t("disk.fillsBasis", {
										count: forecast.basedOnDays,
										pace: formatBytes(forecast.bytesPerDay),
									})
								: forecast.kind === "stable"
									? t("disk.stableBasis", { count: forecast.basedOnDays })
									: t("disk.collectingBasis")}
						</Text>
					</VStack>
				</VStack>
			</ChartCard>
			<ChartCard
				caption={
					disk.since
						? t("disk.since", { date: formatMoment(disk.since, bcp47) })
						: undefined
				}
				title={t("disk.historyTitle")}
			>
				{disk.days.length > 0 ? (
					<FreeSpaceChart days={disk.days} />
				) : (
					<CompactEmpty>{t("disk.historyEmpty")}</CompactEmpty>
				)}
			</ChartCard>
		</Grid>
	);
}

export function DiskSection() {
	const { t } = useTranslation("stats");
	const query = useQuery(trpc.stats.disk.queryOptions({ timezone }));
	return (
		<StatsGroup title={t("disk.title")}>
			<QueryState query={query}>
				{(disk) => <DiskView disk={disk} />}
			</QueryState>
		</StatsGroup>
	);
}
