"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Icon } from "@astryxdesign/core/Icon";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, ChartLine } from "lucide-react";
import { type ComponentPropsWithoutRef, forwardRef } from "react";
import { useTranslation } from "react-i18next";
import {
	Area,
	AreaChart,
	ReferenceLine,
	ResponsiveContainer,
	Tooltip,
	YAxis,
} from "recharts";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatBytes, formatSpeed } from "#/shared/lib/format";
import { trpc } from "#/shared/lib/trpc";

import {
	type PulseMood,
	pulseMood,
	type PulsePoint,
	pulsePoints,
	type TransferPulseData,
} from "./home-view";

const POLL_MS = 5_000;
const CHART_HEIGHT = 48;

/** Same series colors as the Stats page. */
const colors = {
	download: "var(--color-data-categorical-orange)",
	upload: "var(--color-data-categorical-blue)",
	zero: "var(--color-border-emphasized)",
};

const MOOD_DOT: Record<
	PulseMood,
	"accent" | "success" | "neutral" | "warning"
> = {
	downloading: "accent",
	seeding: "success",
	quiet: "neutral",
	offline: "warning",
};

const RouterLink = forwardRef<
	HTMLAnchorElement,
	ComponentPropsWithoutRef<"a"> & { href?: string }
>(function RouterLink({ href, ...props }, ref) {
	return <Link ref={ref} to={href ?? "/"} {...props} />;
});

function Flow({
	direction,
	value,
	isStrong = false,
}: {
	direction: "download" | "upload";
	value: string;
	isStrong?: boolean;
}) {
	const { t } = useTranslation("home");
	return (
		<HStack gap={1} vAlign="center">
			<Icon
				aria-label={t(`pulse.${direction}`)}
				icon={direction === "download" ? ArrowDown : ArrowUp}
				size="sm"
				className={
					direction === "download"
						? "text-(--color-data-categorical-orange)"
						: "text-(--color-data-categorical-blue)"
				}
			/>
			<Text
				hasTabularNumbers
				size={isStrong ? "lg" : undefined}
				weight={isStrong ? "semibold" : undefined}
			>
				{value}
			</Text>
		</HStack>
	);
}

function PulseTooltip({
	active,
	payload,
}: {
	active?: boolean;
	payload?: readonly { payload?: PulsePoint }[];
}) {
	const { bcp47 } = useLocale();
	const point = payload?.[0]?.payload;
	if (!active || !point) {
		return null;
	}
	return (
		<Card padding={2}>
			<VStack gap={1}>
				<Text type="supporting">
					{new Date(point.t).toLocaleTimeString(bcp47)}
				</Text>
				<Flow direction="download" value={formatSpeed(point.down)} />
				<Flow direction="upload" value={formatSpeed(-point.up)} />
			</VStack>
		</Card>
	);
}

/** Ten minutes of traffic around one zero line: downloads rise, uploads hang below. */
function PulseChart({ points }: { points: PulsePoint[] }) {
	const { t } = useTranslation("home");
	return (
		<VStack aria-label={t("pulse.chart")} role="img" width="100%">
			<ResponsiveContainer height={CHART_HEIGHT} width="100%">
				<AreaChart
					data={points}
					margin={{ top: 2, right: 0, bottom: 2, left: 0 }}
				>
					<YAxis
						domain={[
							(min: number) => Math.min(min, 0),
							(max: number) => Math.max(max, 1),
						]}
						hide
					/>
					<ReferenceLine stroke={colors.zero} y={0} />
					<Tooltip
						allowEscapeViewBox={{ x: false, y: true }}
						content={<PulseTooltip />}
						cursor={{ stroke: colors.zero }}
						wrapperStyle={{ zIndex: 1 }}
					/>
					{(["down", "up"] as const).map((key) => {
						const color = key === "down" ? colors.download : colors.upload;
						return (
							<Area
								dataKey={key}
								fill={color}
								fillOpacity={0.2}
								isAnimationActive={false}
								key={key}
								stroke={color}
								strokeWidth={2}
								type="monotone"
							/>
						);
					})}
				</AreaChart>
			</ResponsiveContainer>
		</VStack>
	);
}

function PulseBody({
	data,
	updatedAt,
}: {
	data: TransferPulseData;
	updatedAt: number;
}) {
	const { t } = useTranslation("home");
	const { isMobile } = useAppShellMobile();
	const { live, today } = data;
	const mood = pulseMood(live);
	const points = pulsePoints(data, updatedAt);
	const hasTraffic = points.some((point) => point.down > 0 || point.up < 0);
	const label = t(`pulse.mood.${mood}`);

	const status = (
		<VStack gap={0.5}>
			<HStack gap={2} vAlign="center">
				<StatusDot
					isPulsing={mood === "downloading"}
					label={label}
					variant={MOOD_DOT[mood]}
				/>
				<Text weight="semibold">{label}</Text>
			</HStack>
			<Text hasTabularNumbers type="supporting">
				{live ? t("pulse.active", live) : t("pulse.offlineHint")}
			</Text>
		</VStack>
	);
	const speeds = live ? (
		<HStack gap={4} vAlign="center">
			<Flow
				direction="download"
				isStrong
				value={formatSpeed(live.downloadSpeed)}
			/>
			<Flow direction="upload" isStrong value={formatSpeed(live.uploadSpeed)} />
		</HStack>
	) : null;
	const chart = (
		<StackItem className="min-w-0" size="fill">
			{hasTraffic ? <PulseChart points={points} /> : null}
		</StackItem>
	);
	const traffic = today ? (
		<HStack gap={3} vAlign="center">
			<Text type="supporting">{t("pulse.today")}</Text>
			<Flow direction="download" value={formatBytes(today.downloadedBytes)} />
			<Flow direction="upload" value={formatBytes(today.uploadedBytes)} />
		</HStack>
	) : null;
	const statsLink = (
		<Button
			as={RouterLink}
			href="/stats"
			icon={<Icon icon={ChartLine} size="sm" />}
			label={t("pulse.stats")}
			size="sm"
			variant="ghost"
		/>
	);

	if (isMobile) {
		return (
			<VStack gap={2} width="100%">
				<HStack gap={3} justify="between" vAlign="start" width="100%">
					<StackItem className="min-w-0" size="fill">
						{status}
					</StackItem>
					<StackItem className="shrink-0">{statsLink}</StackItem>
				</HStack>
				{speeds || hasTraffic ? (
					<HStack gap={4} vAlign="center" width="100%">
						{speeds}
						{chart}
					</HStack>
				) : null}
				{traffic}
			</VStack>
		);
	}

	return (
		<HStack gap={5} vAlign="center" width="100%">
			{status}
			{speeds}
			{chart}
			{traffic}
			{statsLink}
		</HStack>
	);
}

/** One live line about the engine; everything else about traffic lives on /stats. */
export function TransferPulse() {
	const { t } = useTranslation("home");
	const query = useQuery({
		...trpc.home.transferPulse.queryOptions(),
		refetchInterval: POLL_MS,
	});

	if (query.isLoading) {
		return <Skeleton height={72} />;
	}

	return (
		<Card elevation="low" padding={3} width="100%">
			{query.data ? (
				<PulseBody data={query.data} updatedAt={query.dataUpdatedAt} />
			) : (
				<Text color="secondary">{t("pulse.failed")}</Text>
			)}
		</Card>
	);
}
