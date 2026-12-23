"use client";

import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import {
	pixel,
	proportional,
	Table,
	type TableColumn,
	useTableSortable,
} from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { useQuery } from "@tanstack/react-query";
import { CircleCheck, Download } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatBytes, formatProgress } from "#/shared/lib/format";
import { transfersByTorrentId } from "#/shared/lib/transfers-by-torrent";
import { trpc } from "#/shared/lib/trpc";
import { TorrentFileButton } from "#/shared/ui/torrent-file-button";
import { TrackerSourceBadge } from "#/shared/ui/tracker-source-badge";

import { DownloadReleaseDialog } from "./download-release-dialog";
import { KIND_ICONS, ReleaseCover } from "./release-cover";
import {
	columnSortState,
	isSortColumn,
	nextColumnSort,
	type Release,
	type ReleaseSort,
	releaseTime,
} from "./release-view";
import { type ReleaseCoverState, useCovers } from "./use-covers";

/** Next to the sidebar the table needs this much, or it scrolls sideways. */
const TABLE_FITS = "(min-width: 78rem)";
const TRANSFER_POLL_MS = 5_000;
/** Fewer seeds than this download, but slowly. */
const HEALTHY_SEEDS = 5;

/** Download progress (0–1) of the releases that are in the engine. */
function useReleaseProgress(releases: Release[]): Map<string, number> {
	// Fails while the engine is down; the releases are then shown without it.
	const { data } = useQuery({
		...trpc.engine.list.queryOptions(),
		refetchOnWindowFocus: false,
		refetchInterval: (query) => {
			const transfers = transfersByTorrentId(query.state.data ?? []);
			return releases.some((release) => {
				const transfer = transfers.get(release.torrentId);
				return transfer !== undefined && transfer.progress < 1;
			})
				? TRANSFER_POLL_MS
				: false;
		},
	});
	return useMemo(
		() =>
			new Map(
				[...transfersByTorrentId(data ?? [])].map(([id, transfer]) => [
					id,
					transfer.progress,
				]),
			),
		[data],
	);
}

const RESOLUTION_VARIANT = {
	"4K": "purple",
	"1080p": "blue",
	"720p": "cyan",
	SD: "neutral",
} as const;

function Quality({ release }: { release: Release }) {
	return (
		<HStack gap={1} wrap="wrap">
			{release.resolution ? (
				<Badge
					label={release.resolution}
					variant={RESOLUTION_VARIANT[release.resolution]}
				/>
			) : null}
			{release.hdr === "HDR" ? <Badge label="HDR" variant="orange" /> : null}
		</HStack>
	);
}

const HEALTH_VARIANT = {
	healthy: "success",
	slow: "warning",
	dead: "error",
} as const;

function Peers({ release }: { release: Release }) {
	const { t } = useTranslation("search");
	const { seeds, leeches } = release;
	const health =
		seeds >= HEALTHY_SEEDS ? "healthy" : seeds > 0 ? "slow" : "dead";

	return (
		<HStack gap={2} vAlign="center">
			<StatusDot
				label={t(`release.${health}`)}
				tooltip={t(`release.${health}`)}
				variant={HEALTH_VARIANT[health]}
			/>
			<Text
				aria-label={t("release.peers", { seeds, leeches })}
				hasTabularNumbers
				type="body"
			>
				{seeds}{" "}
				<Text color="secondary" hasTabularNumbers type="supporting">
					/ {leeches}
				</Text>
			</Text>
		</HStack>
	);
}

function KindLabel({ release }: { release: Release }) {
	const { t } = useTranslation("search");
	return (
		<HStack gap={1} vAlign="center">
			<Icon color="secondary" icon={KIND_ICONS[release.kind]} size="xsm" />
			<Text color="secondary" type="supporting">
				{t(`kinds.${release.kind}`)}
			</Text>
		</HStack>
	);
}

function TitleLink({
	release,
	maxLines,
}: {
	release: Release;
	maxLines: number;
}) {
	const { t } = useTranslation("search");
	return (
		<Link
			color="primary"
			href={release.topicUrl}
			label={t("release.openTopic", { title: release.title })}
			maxLines={maxLines}
			rel="noopener noreferrer"
			target="_blank"
			weight="medium"
		>
			{release.title}
		</Link>
	);
}

function Actions({
	release,
	progress,
	onDownload,
}: {
	release: Release;
	progress: number | undefined;
	onDownload: (release: Release) => void;
}) {
	const { t } = useTranslation("search");

	return (
		<HStack gap={1} vAlign="center">
			{progress === undefined ? (
				<Button
					icon={<Icon icon={Download} size="sm" />}
					label={t("release.download")}
					onClick={() => onDownload(release)}
					size="sm"
					variant="secondary"
				/>
			) : (
				<HStack className="min-h-8" gap={1} paddingInline={2} vAlign="center">
					<Icon
						color={progress >= 1 ? "success" : "accent"}
						icon={progress >= 1 ? CircleCheck : Download}
						size="sm"
					/>
					<Text hasTabularNumbers type="supporting">
						{progress >= 1
							? t("release.downloaded")
							: t("release.downloading", {
									progress: formatProgress(progress),
								})}
					</Text>
				</HStack>
			)}
			<IconButton
				href={release.topicUrl}
				icon={<Icon icon="externalLink" size="sm" />}
				label={t("release.openTopic", { title: release.title })}
				rel="noopener noreferrer"
				size="sm"
				target="_blank"
				tooltip={t("release.onTracker")}
				variant="ghost"
			/>
			<TorrentFileButton
				title={release.title}
				torrentFileUrl={release.torrentFileUrl}
			/>
		</HStack>
	);
}

type RowsProps = {
	releases: Release[];
	coverOf: (release: Release) => ReleaseCoverState;
	progress: Map<string, number>;
	onDownload: (release: Release) => void;
};

function useReleaseDate() {
	const { bcp47 } = useLocale();
	return (release: Release) => {
		const time = releaseTime(release);
		return time > 0
			? new Date(time).toLocaleDateString(bcp47, {
					day: "numeric",
					month: "short",
					year: "numeric",
				})
			: "—";
	};
}

function ReleaseTable({
	releases,
	coverOf,
	progress,
	onDownload,
	sort,
	onSortChange,
}: RowsProps & {
	sort: ReleaseSort | undefined;
	onSortChange: ((sort: ReleaseSort | undefined) => void) | undefined;
}) {
	const { t } = useTranslation("search");
	const formatDate = useReleaseDate();
	const isSortable = onSortChange !== undefined;
	const sortPlugin = useTableSortable<Release>({
		sort: columnSortState(sort),
		// The header knows only up and down; which column was hit is what counts.
		onSortChange: (next) => {
			const column = next[0]?.sortKey ?? columnSortState(sort)[0]?.sortKey;
			if (column && isSortColumn(column)) {
				onSortChange?.(nextColumnSort(column, sort));
			}
		},
	});

	const hasQuality = releases.some((release) => release.resolution);
	const columns: TableColumn<Release>[] = [
		{
			key: "title",
			header: t("columns.title"),
			width: proportional(1, { minWidth: 240 }),
			renderCell: (release) => (
				<HStack gap={3} vAlign="center" width="100%">
					<ReleaseCover
						cover={coverOf(release)}
						kind={release.kind}
						title={release.title}
					/>
					<StackItem className="min-w-0" size="fill">
						<VStack gap={1.5}>
							<TitleLink maxLines={3} release={release} />
							<HStack gap={2} vAlign="center" wrap="wrap">
								<TrackerSourceBadge torrentId={release.torrentId} />
								<KindLabel release={release} />
							</HStack>
						</VStack>
					</StackItem>
				</HStack>
			),
		},
		...(hasQuality
			? [
					{
						key: "quality",
						header: t("columns.quality"),
						width: pixel(128),
						renderCell: (release: Release) => <Quality release={release} />,
					},
				]
			: []),
		{
			key: "size",
			header: t("columns.size"),
			width: pixel(108),
			align: "end",
			sortable: isSortable,
			renderCell: (release) => (
				<Text hasTabularNumbers>{formatBytes(release.size)}</Text>
			),
		},
		{
			key: "seeds",
			header: t("columns.peers"),
			width: pixel(152),
			sortable: isSortable,
			renderCell: (release) => <Peers release={release} />,
		},
		{
			key: "date",
			header: t("columns.date"),
			width: pixel(120),
			sortable: isSortable,
			renderCell: (release) => (
				<Text color="secondary" hasTabularNumbers type="supporting">
					{formatDate(release)}
				</Text>
			),
		},
		{
			key: "actions",
			header: "",
			width: pixel(212),
			align: "end",
			renderCell: (release) => (
				<Actions
					onDownload={onDownload}
					progress={progress.get(release.torrentId)}
					release={release}
				/>
			),
		},
	];

	return (
		<Card className="overflow-hidden" padding={0} width="100%">
			<Table
				columns={columns}
				data={releases}
				density="balanced"
				hasHover
				idKey="torrentId"
				plugins={{ sort: sortPlugin }}
				textOverflow="wrap"
			/>
		</Card>
	);
}

function ReleaseList({ releases, coverOf, progress, onDownload }: RowsProps) {
	const formatDate = useReleaseDate();

	return (
		<List hasDividers>
			{releases.map((release) => (
				<ListItem
					align="start"
					description={
						<VStack gap={2} paddingBlock={1} width="100%">
							<HStack gap={1} vAlign="center" wrap="wrap">
								<TrackerSourceBadge torrentId={release.torrentId} />
								<Quality release={release} />
								<KindLabel release={release} />
							</HStack>
							<HStack gap={3} vAlign="center" wrap="wrap">
								<Text hasTabularNumbers weight="medium">
									{formatBytes(release.size)}
								</Text>
								<Peers release={release} />
								<Text color="secondary" type="supporting">
									{formatDate(release)}
								</Text>
							</HStack>
							<Actions
								onDownload={onDownload}
								progress={progress.get(release.torrentId)}
								release={release}
							/>
						</VStack>
					}
					key={release.torrentId}
					label={<TitleLink maxLines={3} release={release} />}
					startContent={
						<ReleaseCover
							cover={coverOf(release)}
							kind={release.kind}
							title={release.title}
						/>
					}
				/>
			))}
		</List>
	);
}

/** Releases to compare and download: a table, or a list where it is narrow. */
export function ReleaseRows({
	releases,
	sort,
	onSortChange,
}: {
	releases: Release[];
	sort?: ReleaseSort | undefined;
	/** Makes the table's headers sort; the caller passes sorted releases. */
	onSortChange?: (sort: ReleaseSort | undefined) => void;
}) {
	const isTable = useMediaQuery(TABLE_FITS);
	const coverOf = useCovers(releases);
	const progress = useReleaseProgress(releases);
	const [picked, setPicked] = useState<Release | null>(null);
	const rows = { releases, coverOf, progress, onDownload: setPicked };

	return (
		<>
			{isTable ? (
				<ReleaseTable {...rows} onSortChange={onSortChange} sort={sort} />
			) : (
				<ReleaseList {...rows} />
			)}
			<DownloadReleaseDialog
				key={picked?.torrentId}
				onClose={() => setPicked(null)}
				release={picked}
			/>
		</>
	);
}
