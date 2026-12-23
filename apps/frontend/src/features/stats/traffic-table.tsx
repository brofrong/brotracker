"use client";

import { Collapsible } from "@astryxdesign/core/Collapsible";
import {
	proportional,
	Table,
	type TableColumn,
} from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatBytes, formatSpeed } from "#/shared/lib/format";

import { formatBucket, formatRatio } from "./format";
import type { TrafficBucket } from "./types";

/** Keeps words whole on a phone; the table scrolls sideways instead. */
const AMOUNT_WIDTH = proportional(1, { minWidth: 104 });

/** Every number of the traffic charts, newest first. */
export function TrafficTable({ buckets }: { buckets: TrafficBucket[] }) {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const dash = t("noData");
	const bytes = (value: number | null, isPartial: boolean) =>
		value === null ? dash : `${isPartial ? "≥ " : ""}${formatBytes(value)}`;

	const columns: TableColumn<TrafficBucket>[] = [
		{
			key: "start",
			width: proportional(1.5, { minWidth: 150 }),
			header: t("table.period"),
			renderCell: (bucket) => formatBucket(bucket, bcp47),
		},
		{
			key: "uploadedBytes",
			width: AMOUNT_WIDTH,
			header: t("traffic.uploaded"),
			align: "end",
			renderCell: (bucket) => bytes(bucket.uploadedBytes, bucket.isPartial),
		},
		{
			key: "downloadedBytes",
			width: AMOUNT_WIDTH,
			header: t("traffic.downloaded"),
			align: "end",
			renderCell: (bucket) => bytes(bucket.downloadedBytes, bucket.isPartial),
		},
		{
			key: "uploadSpeed",
			width: AMOUNT_WIDTH,
			header: t("table.uploadSpeed"),
			align: "end",
			renderCell: ({ uploadSpeed }) =>
				uploadSpeed ? formatSpeed(uploadSpeed.avg) : dash,
		},
		{
			key: "downloadSpeed",
			width: AMOUNT_WIDTH,
			header: t("table.downloadSpeed"),
			align: "end",
			renderCell: ({ downloadSpeed }) =>
				downloadSpeed ? formatSpeed(downloadSpeed.avg) : dash,
		},
		{
			key: "ratio",
			width: proportional(1, { minWidth: 88 }),
			header: t("ratio.label"),
			align: "end",
			renderCell: ({ ratio }) =>
				ratio === null ? dash : formatRatio(ratio, bcp47),
		},
	];

	return (
		<Collapsible
			defaultIsOpen={false}
			trigger={<Text weight="medium">{t("table.trigger")}</Text>}
		>
			<Table
				columns={columns}
				data={[...buckets].reverse()}
				density="compact"
				idKey="start"
			/>
		</Collapsible>
	);
}
