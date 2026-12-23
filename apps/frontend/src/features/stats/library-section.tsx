"use client";

import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
import { List, ListItem } from "@astryxdesign/core/List";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import {
	SegmentedControl,
	SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatBytes } from "#/shared/lib/format";
import { trpc } from "#/shared/lib/trpc";

import { formatMoment, formatNumber, formatRatio, formatShare } from "./format";
import { ChartCard, CompactEmpty, QueryState, StatsGroup } from "./stats-parts";
import type { LibraryReport, LibraryTorrent } from "./types";

type Measure = "sizeBytes" | "count";

/** One way to split the library: a bar per part, as a share of the whole. */
function BreakdownCard({
	title,
	slices,
	labelOf,
	measure,
}: {
	title: string;
	slices: { key: string; count: number; sizeBytes: number }[];
	labelOf: (key: string) => string;
	measure: Measure;
}) {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const total = slices.reduce((sum, slice) => sum + slice[measure], 0);

	return (
		<ChartCard title={title}>
			<VStack gap={3} width="100%">
				{[...slices]
					.sort((a, b) => b[measure] - a[measure])
					.map((slice) => (
						<ProgressBar
							formatValueLabel={(value) =>
								t("library.slice", {
									value:
										measure === "count"
											? formatNumber(value, bcp47)
											: formatBytes(value),
									share: formatShare(total > 0 ? value / total : 0, bcp47),
								})
							}
							hasValueLabel
							key={slice.key}
							label={labelOf(slice.key)}
							max={total || 1}
							value={slice[measure]}
						/>
					))}
			</VStack>
		</ChartCard>
	);
}

function TopTorrents({
	torrents,
	valueOf,
	descriptionOf,
}: {
	torrents: LibraryTorrent[];
	valueOf: (torrent: LibraryTorrent) => string;
	descriptionOf: (torrent: LibraryTorrent) => string;
}) {
	return (
		<List density="compact" edge="flush" hasDividers>
			{torrents.map((torrent) => (
				<ListItem
					description={descriptionOf(torrent)}
					endContent={
						<Text hasTabularNumbers weight="semibold">
							{valueOf(torrent)}
						</Text>
					}
					key={torrent.infoHash}
					label={<Text maxLines={1}>{torrent.name}</Text>}
				/>
			))}
		</List>
	);
}

function LibraryView({
	library,
	measure,
}: {
	library: LibraryReport;
	measure: Measure;
}) {
	const { t } = useTranslation("stats");
	const { t: tCommon } = useTranslation("common");
	const { bcp47 } = useLocale();

	if (library.count === 0) {
		return (
			<EmptyState
				description={t("library.emptyDescription")}
				headingLevel={3}
				title={t("library.emptyTitle")}
			/>
		);
	}

	return (
		<VStack gap={3} width="100%">
			<Grid columns={{ minWidth: 240, max: 4 }} gap={3} width="100%">
				<BreakdownCard
					labelOf={(key) => t(`library.kinds.${key}`)}
					measure={measure}
					slices={library.byKind}
					title={t("library.byKind")}
				/>
				<BreakdownCard
					labelOf={(key) => (key === "unknown" ? t("library.unknown") : key)}
					measure={measure}
					slices={library.byResolution}
					title={t("library.byResolution")}
				/>
				<BreakdownCard
					labelOf={(key) => (key === "unknown" ? t("library.unknown") : key)}
					measure={measure}
					slices={library.byHdr}
					title={t("library.byHdr")}
				/>
				<BreakdownCard
					labelOf={(key) =>
						key === "none"
							? t("library.noTracker")
							: tCommon(`trackerSource.${key}`)
					}
					measure={measure}
					slices={library.byTracker}
					title={t("library.byTracker")}
				/>
			</Grid>
			<Grid columns={{ minWidth: 320, max: 2 }} gap={3} width="100%">
				<ChartCard
					caption={
						library.uploadsSince
							? t("library.uploadsSince", {
									date: formatMoment(library.uploadsSince, bcp47),
								})
							: undefined
					}
					title={t("library.mostUploaded")}
				>
					{library.mostUploaded.length > 0 ? (
						<TopTorrents
							descriptionOf={(torrent) =>
								[
									torrent.sizeBytes > 0 &&
										t("library.timesSize", {
											ratio: formatRatio(
												torrent.uploadedBytes / torrent.sizeBytes,
												bcp47,
											),
										}),
									torrent.isRemoved && t("library.removed"),
								]
									.filter(Boolean)
									.join(" · ")
							}
							torrents={library.mostUploaded}
							valueOf={(torrent) => formatBytes(torrent.uploadedBytes)}
						/>
					) : (
						<CompactEmpty>{t("library.noUploads")}</CompactEmpty>
					)}
				</ChartCard>
				<ChartCard
					caption={t("library.largestCaption")}
					title={t("library.largest")}
				>
					<TopTorrents
						descriptionOf={(torrent) =>
							t("library.uploadedAmount", {
								value: formatBytes(torrent.uploadedBytes),
							})
						}
						torrents={library.largest}
						valueOf={(torrent) => formatBytes(torrent.sizeBytes)}
					/>
				</ChartCard>
			</Grid>
		</VStack>
	);
}

export function LibrarySection() {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const [measure, setMeasure] = useState<Measure>("sizeBytes");
	const query = useQuery(trpc.stats.library.queryOptions());
	const library = query.data;

	return (
		<StatsGroup
			actions={
				library && library.count > 0 ? (
					<SegmentedControl
						label={t("library.measureLabel")}
						onChange={(value) => setMeasure(value as Measure)}
						size="sm"
						value={measure}
					>
						<SegmentedControlItem
							label={t("library.bySize")}
							value="sizeBytes"
						/>
						<SegmentedControlItem label={t("library.byCount")} value="count" />
					</SegmentedControl>
				) : null
			}
			caption={
				library && library.count > 0
					? t("library.caption", {
							count: library.count,
							formatted: formatNumber(library.count, bcp47),
							size: formatBytes(library.sizeBytes),
						})
					: undefined
			}
			title={t("library.title")}
		>
			<QueryState query={query}>
				{(data) => <LibraryView library={data} measure={measure} />}
			</QueryState>
		</StatsGroup>
	);
}
