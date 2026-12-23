"use client";

import { useTranslation } from "react-i18next";
import {
	Area,
	Bar,
	BarChart,
	CartesianGrid,
	ComposedChart,
	Line,
	LineChart,
	ReferenceArea,
	ReferenceLine,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatBytes, formatSpeed } from "#/shared/lib/format";

import { byteTicks, formatByteTick, gapRuns, isIsolated } from "./chart-data";
import { formatBucket, formatBucketTick, formatRatio } from "./format";
import {
	axisTick,
	ChartCard,
	chartColors,
	chartMargin,
	ChartTooltip,
	CompactEmpty,
	LegendItem,
	Y_AXIS_WIDTH,
} from "./stats-parts";
import type { TrafficBucket, TrafficReport } from "./types";

type TooltipProps<T> = {
	active?: boolean;
	payload?: readonly { payload?: T }[];
};

function hoveredPoint<T>({ active, payload }: TooltipProps<T>): T | null {
	return (active && payload?.[0]?.payload) || null;
}

function useBucketAxis(report: TrafficReport) {
	const { bcp47 } = useLocale();
	return {
		axisLine: false,
		dataKey: "start",
		interval: "preserveStartEnd",
		minTickGap: 24,
		tick: axisTick,
		tickFormatter: (start: string) =>
			formatBucketTick(start, report.granularity, bcp47),
		tickLine: false,
	} as const;
}

function valueAxis(
	max: number,
	format = (value: number) => formatByteTick(value, max),
) {
	const ticks = byteTicks(max);
	return {
		axisLine: false,
		domain: [0, ticks.at(-1) ?? 0],
		tick: axisTick,
		tickFormatter: format,
		tickLine: false,
		ticks,
		width: Y_AXIS_WIDTH,
	};
}

/** Marks a point the line cannot reach: both neighbours are missing. */
function isolatedDot(values: (number | null)[], color: string) {
	return function IsolatedDot({
		cx,
		cy,
		index,
	}: {
		cx?: number;
		cy?: number;
		index?: number;
	}) {
		return index !== undefined &&
			cx != null &&
			cy != null &&
			isIsolated(values, index) ? (
			<circle cx={cx} cy={cy} fill={color} key={index} r={4} />
		) : (
			<g key={index} />
		);
	};
}

type TrafficPoint = TrafficBucket & { down: number | null };

function TrafficTooltip(props: TooltipProps<TrafficPoint>) {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const point = hoveredPoint(props);
	if (!point) return null;
	const isKnown =
		point.uploadedBytes !== null && point.downloadedBytes !== null;
	return (
		<ChartTooltip
			note={
				isKnown
					? point.isPartial
						? t("traffic.partial")
						: undefined
					: t("noRecords")
			}
			rows={
				isKnown
					? [
							{
								color: chartColors.upload,
								label: t("traffic.uploaded"),
								value: formatBytes(point.uploadedBytes ?? 0),
							},
							{
								color: chartColors.download,
								label: t("traffic.downloaded"),
								value: formatBytes(point.downloadedBytes ?? 0),
							},
						]
					: []
			}
			title={formatBucket(point, bcp47)}
		/>
	);
}

/** Uploads grow up and downloads down from one baseline, a slot per bucket. */
export function TrafficChart({ report }: { report: TrafficReport }) {
	const { t } = useTranslation("stats");
	const xAxis = useBucketAxis(report);
	const points = report.buckets.map((bucket): TrafficPoint => ({
		...bucket,
		down: bucket.downloadedBytes === null ? null : -bucket.downloadedBytes,
	}));
	const gaps = gapRuns(
		points,
		(point) => point.start,
		(point) => point.down !== null,
	);
	const max = Math.max(
		...points.map((p) => Math.max(p.uploadedBytes ?? 0, -(p.down ?? 0))),
	);
	const half = byteTicks(max);
	const ticks = [
		...half
			.slice(1)
			.map((tick) => -tick)
			.reverse(),
		...half,
	];

	return (
		<ChartCard
			legend={
				<>
					<LegendItem
						color={chartColors.upload}
						label={t("traffic.uploaded")}
					/>
					<LegendItem
						color={chartColors.download}
						label={t("traffic.downloaded")}
					/>
					{gaps.length > 0 ? (
						<LegendItem color={chartColors.gap} label={t("noRecords")} />
					) : null}
				</>
			}
			title={t(`traffic.chartTitle.${report.granularity}`)}
		>
			<ResponsiveContainer height={300} width="100%">
				<BarChart
					accessibilityLayer
					data={points}
					margin={chartMargin}
					stackOffset="sign"
				>
					<CartesianGrid stroke={chartColors.grid} vertical={false} />
					{gaps.map((gap) => (
						<ReferenceArea
							fill={chartColors.gap}
							fillOpacity={0.6}
							key={gap.from}
							x1={gap.from}
							x2={gap.to}
						/>
					))}
					<XAxis {...xAxis} />
					<YAxis
						{...valueAxis(max)}
						domain={[ticks[0] ?? 0, ticks.at(-1) ?? 0]}
						ticks={ticks}
					/>
					<Tooltip
						content={<TrafficTooltip />}
						cursor={{ fill: chartColors.grid }}
						isAnimationActive={false}
					/>
					<ReferenceLine stroke={chartColors.reference} y={0} />
					<Bar
						dataKey="uploadedBytes"
						fill={chartColors.upload}
						isAnimationActive={false}
						maxBarSize={24}
						radius={[4, 4, 0, 0]}
						stackId="traffic"
					/>
					<Bar
						dataKey="down"
						fill={chartColors.download}
						isAnimationActive={false}
						maxBarSize={24}
						radius={[4, 4, 0, 0]}
						stackId="traffic"
					/>
				</BarChart>
			</ResponsiveContainer>
		</ChartCard>
	);
}

type SpeedPoint = TrafficBucket & {
	avg: number | null;
	band: [number, number] | null;
};

function SpeedTooltip(props: TooltipProps<SpeedPoint> & { color: string }) {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const point = hoveredPoint(props);
	if (!point) return null;
	return (
		<ChartTooltip
			note={point.band ? undefined : t("noActivity")}
			rows={
				point.band && point.avg !== null
					? [
							{
								color: props.color,
								label: t("speed.average"),
								value: formatSpeed(point.avg),
							},
							{ label: t("speed.max"), value: formatSpeed(point.band[1]) },
							{ label: t("speed.min"), value: formatSpeed(point.band[0]) },
						]
					: []
			}
			title={formatBucket(point, bcp47)}
		/>
	);
}

/** Average speed while something was moving, inside its min–max band. */
export function SpeedChart({
	report,
	direction,
}: {
	report: TrafficReport;
	direction: "upload" | "download";
}) {
	const { t } = useTranslation("stats");
	const xAxis = useBucketAxis(report);
	const color = chartColors[direction];
	const points = report.buckets.map((bucket): SpeedPoint => {
		const speed =
			direction === "upload" ? bucket.uploadSpeed : bucket.downloadSpeed;
		return {
			...bucket,
			avg: speed?.avg ?? null,
			band: speed ? [speed.min, speed.max] : null,
		};
	});
	const max = Math.max(...points.map((point) => point.band?.[1] ?? 0));

	return (
		<ChartCard
			caption={t("speed.caption")}
			title={t(`speed.${direction}Title`)}
		>
			{max === 0 ? (
				<CompactEmpty>{t("noActivity")}</CompactEmpty>
			) : (
				<ResponsiveContainer height={200} width="100%">
					<ComposedChart accessibilityLayer data={points} margin={chartMargin}>
						<CartesianGrid stroke={chartColors.grid} vertical={false} />
						<XAxis {...xAxis} />
						<YAxis
							{...valueAxis(max, (value) =>
								value === 0 ? "0" : `${formatByteTick(value, max)}/s`,
							)}
							width={72}
						/>
						<Tooltip
							content={<SpeedTooltip color={color} />}
							cursor={{ stroke: chartColors.reference }}
							isAnimationActive={false}
						/>
						<Area
							activeDot={false}
							dataKey="band"
							fill={color}
							fillOpacity={0.12}
							isAnimationActive={false}
							stroke="none"
							type="monotone"
						/>
						<Line
							dataKey="avg"
							dot={isolatedDot(
								points.map((point) => point.avg),
								color,
							)}
							isAnimationActive={false}
							stroke={color}
							strokeLinecap="round"
							strokeWidth={2}
							type="monotone"
						/>
					</ComposedChart>
				</ResponsiveContainer>
			)}
		</ChartCard>
	);
}

function RatioTooltip(props: TooltipProps<TrafficBucket>) {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const point = hoveredPoint(props);
	if (!point) return null;
	return (
		<ChartTooltip
			note={point.ratio === null ? t("noRecords") : undefined}
			rows={
				point.ratio === null
					? []
					: [
							{
								color: chartColors.single,
								label: t("ratio.label"),
								value: formatRatio(point.ratio, bcp47),
							},
						]
			}
			title={formatBucket(point, bcp47)}
		/>
	);
}

/** The all-time ratio as it stood at the end of each bucket. */
export function RatioChart({ report }: { report: TrafficReport }) {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const xAxis = useBucketAxis(report);
	const ratios = report.buckets.map((bucket) => bucket.ratio);
	const known = ratios.filter((ratio) => ratio !== null);
	const isNearOne = known.some((ratio) => ratio < 1.2);

	return (
		<ChartCard caption={t("ratio.caption")} title={t("ratio.title")}>
			{known.length === 0 ? (
				<CompactEmpty>{t("noRecords")}</CompactEmpty>
			) : (
				<ResponsiveContainer height={200} width="100%">
					<LineChart
						accessibilityLayer
						data={report.buckets}
						margin={chartMargin}
					>
						<CartesianGrid stroke={chartColors.grid} vertical={false} />
						<XAxis {...xAxis} />
						<YAxis
							axisLine={false}
							domain={["auto", "auto"]}
							tick={axisTick}
							tickCount={4}
							tickFormatter={(value: number) => formatRatio(value, bcp47)}
							tickLine={false}
							width={44}
						/>
						<Tooltip
							content={<RatioTooltip />}
							cursor={{ stroke: chartColors.reference }}
							isAnimationActive={false}
						/>
						{isNearOne ? (
							<ReferenceLine
								ifOverflow="extendDomain"
								label={{
									...axisTick,
									position: "insideBottomRight",
									value: t("ratio.even"),
								}}
								stroke={chartColors.reference}
								strokeDasharray="6 4"
								strokeWidth={1.5}
								y={1}
							/>
						) : null}
						<Line
							dataKey="ratio"
							dot={isolatedDot(ratios, chartColors.single)}
							isAnimationActive={false}
							stroke={chartColors.single}
							strokeLinecap="round"
							strokeWidth={2}
							type="monotone"
						/>
					</LineChart>
				</ResponsiveContainer>
			)}
		</ChartCard>
	);
}
