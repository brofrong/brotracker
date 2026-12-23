"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Square } from "lucide-react";
import type { ComponentType, ReactNode, SVGProps } from "react";
import { useTranslation } from "react-i18next";

export const chartColors = {
	upload: "var(--color-data-categorical-blue, #0171E3)",
	download: "var(--color-data-categorical-orange, #EB6E00)",
	single: "var(--color-data-categorical-teal, #08A3A3)",
	reference: "var(--color-text-secondary, #4E606F)",
	gap: "var(--color-background-muted, #E2E2E8)",
	grid: "var(--color-border, rgba(5, 54, 89, 0.1))",
};

export const axisTick = {
	fontSize: "var(--font-size-sm, 12px)",
	fill: "var(--color-text-secondary, #4E606F)",
};

export const chartMargin = { top: 8, right: 8, left: 0, bottom: 0 };
export const Y_AXIS_WIDTH = 60;

export type StatIcon = ComponentType<SVGProps<SVGSVGElement>>;

/** One group of the page: a heading, what it covers, and its cards. */
export function StatsGroup({
	title,
	caption,
	actions,
	children,
}: {
	title: string;
	caption?: string;
	actions?: ReactNode;
	children: ReactNode;
}) {
	return (
		<VStack as="section" gap={4} width="100%">
			<HStack gap={3} hAlign="between" vAlign="end" wrap="wrap">
				<VStack gap={1}>
					<Heading level={2}>{title}</Heading>
					{caption ? <Text type="supporting">{caption}</Text> : null}
				</VStack>
				{actions}
			</HStack>
			{children}
		</VStack>
	);
}

/** Loading and error states of a group; `children` once there is data. */
export function QueryState<T>({
	query,
	children,
}: {
	query: { data: T | undefined; isError: boolean };
	children: (data: T) => ReactNode;
}) {
	const { t } = useTranslation("stats");
	if (query.data !== undefined) {
		return children(query.data);
	}
	if (query.isError) {
		return (
			<Banner
				description={t("loadFailed")}
				status="error"
				title={t("loadFailedTitle")}
			/>
		);
	}
	return (
		<HStack gap={3} vAlign="center">
			<Spinner size="sm" />
			<Text type="supporting">{t("loading")}</Text>
		</HStack>
	);
}

export function ChartCard({
	title,
	caption,
	legend,
	children,
}: {
	title: string;
	caption?: ReactNode;
	legend?: ReactNode;
	children: ReactNode;
}) {
	return (
		<Card elevation="low" height="100%" padding={4} width="100%">
			<VStack gap={3} width="100%">
				<VStack gap={1} width="100%">
					<HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
						<Heading level={3}>{title}</Heading>
						{legend ? (
							<HStack gap={3} vAlign="center" wrap="wrap">
								{legend}
							</HStack>
						) : null}
					</HStack>
					{caption ? <Text type="supporting">{caption}</Text> : null}
				</VStack>
				{children}
			</VStack>
		</Card>
	);
}

export function LegendItem({ color, label }: { color: string; label: string }) {
	return (
		<HStack gap={2} vAlign="center">
			<Square aria-hidden="true" color={color} fill={color} size={10} />
			<Text type="supporting">{label}</Text>
		</HStack>
	);
}

export type TooltipRow = { label: string; value: string; color?: string };

export function ChartTooltip({
	title,
	rows,
	note,
}: {
	title: string;
	rows: TooltipRow[];
	note?: string;
}) {
	return (
		<Card elevation="med" padding={3}>
			<VStack gap={1}>
				<Text type="supporting">{title}</Text>
				{rows.map((row) => (
					<HStack gap={2} key={row.label} vAlign="center">
						{row.color ? (
							<Square
								aria-hidden="true"
								color={row.color}
								fill={row.color}
								size={10}
							/>
						) : null}
						<Text hasTabularNumbers weight="semibold">
							{row.value}
						</Text>
						<Text type="supporting">{row.label}</Text>
					</HStack>
				))}
				{note ? <Text type="supporting">{note}</Text> : null}
			</VStack>
		</Card>
	);
}

export function StatTile({
	icon,
	label,
	value,
	hints = [],
}: {
	icon: StatIcon;
	label: string;
	value: string;
	hints?: (string | null | undefined)[];
}) {
	return (
		<Card elevation="low" height="100%" padding={4} width="100%">
			<VStack gap={2} width="100%">
				<HStack gap={2} vAlign="center">
					<Icon color="secondary" icon={icon} size="sm" />
					<Text type="supporting">{label}</Text>
				</HStack>
				<Text size="xl" weight="semibold" wordBreak="break-word">
					{value}
				</Text>
				{hints.some(Boolean) ? (
					<VStack gap={0}>
						{hints.filter(Boolean).map((hint) => (
							<Text key={hint} maxLines={4} type="supporting">
								{hint}
							</Text>
						))}
					</VStack>
				) : null}
			</VStack>
		</Card>
	);
}

export function CompactEmpty({ children }: { children: ReactNode }) {
	return <Text color="secondary">{children}</Text>;
}
