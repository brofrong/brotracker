import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import type { ComponentProps, ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatEta } from "#/shared/lib/format";
import type { LiveTransfer } from "#/shared/lib/trpc-subscription";

import type { PauseAction } from "./detailed-view";
import { StatusChips } from "./filter-chips";
import { TorrentCard, type TorrentTitle } from "./torrent-card";
import {
	bucketOf,
	countBuckets,
	groupForSimpleView,
	maxEta,
	type StatusBucket,
} from "./torrent-filters";

type CardProps = ComponentProps<typeof TorrentCard>;

/** One column on a phone, two where both fit. */
const COLUMNS = { minWidth: 340, max: 2 };
const SKELETON_CARD_COUNT = 6;

export function SimpleViewSkeleton() {
	return (
		<VStack padding={3} width="100%">
			<Grid columns={COLUMNS} gap={3}>
				{Array.from({ length: SKELETON_CARD_COUNT }, (_, index) => (
					<Skeleton height={144} index={index} key={index} width="100%" />
				))}
			</Grid>
		</VStack>
	);
}

export function SimpleView({
	torrents,
	cards,
	bucket,
	onBucketChange,
	onOpen,
	onPlay,
	onPauseAction,
	phone,
}: {
	/** Already narrowed by search; the status chips filter it further. */
	torrents: LiveTransfer[];
	/** Linked Title by torrent hash. */
	cards: Record<string, TorrentTitle> | undefined;
	bucket: StatusBucket;
	onBucketChange: (bucket: StatusBucket) => void;
	onOpen: (hash: string) => void;
	onPlay: (hash: string, fileIdx: number, name: string) => void;
	onPauseAction: (action: PauseAction, ids: string[]) => Promise<void>;
	/**
	 * Set on a phone, where these cards stand in for the table too: they come
	 * sorted, with a menu of row actions, or with checkboxes while selecting.
	 */
	phone?: {
		/** Shown between the status chips and the cards. */
		summary: ReactNode;
		menuFor: (torrent: LiveTransfer) => CardProps["menuItems"];
		/** null while nothing is being picked. */
		selectedKeys: ReadonlySet<string> | null;
		onToggleSelected: (hash: string) => void;
	};
}) {
	const { t } = useTranslation("transfers");
	const { bcp47 } = useLocale();

	const counts = countBuckets(torrents);
	const groups = groupForSimpleView(torrents, phone !== undefined);
	const downloadingEta = maxEta(groups.downloading);

	const grid = (items: LiveTransfer[]) => (
		<Grid columns={COLUMNS} gap={3}>
			{items.map((torrent) => (
				<TorrentCard
					key={torrent.id}
					menuItems={phone?.menuFor(torrent)}
					onOpen={onOpen}
					onPauseAction={onPauseAction}
					onPlay={onPlay}
					selection={
						phone?.selectedKeys
							? {
									isSelected: phone.selectedKeys.has(torrent.id),
									onToggle: () => phone.onToggleSelected(torrent.id),
								}
							: undefined
					}
					title={cards?.[torrent.id]}
					torrent={torrent}
				/>
			))}
		</Grid>
	);

	const group = (label: string, items: LiveTransfer[], aside?: ReactNode) =>
		items.length > 0 ? (
			<VStack gap={3} width="100%">
				<HStack gap={2} vAlign="center" wrap="wrap">
					<Heading level={2}>{label}</Heading>
					{aside}
				</HStack>
				{grid(items)}
			</VStack>
		) : null;

	return (
		<VStack gap={4} padding={3} width="100%">
			<StatusChips
				bucket={bucket}
				counts={counts}
				hasIcons={phone === undefined}
				isScrollable={phone !== undefined}
				onBucketChange={onBucketChange}
			/>
			{phone?.summary}

			{bucket === "all" ? (
				<>
					{group(
						t("groups.downloading"),
						groups.downloading,
						downloadingEta ? (
							<Text hasTabularNumbers type="supporting">
								{t("groups.eta", { eta: formatEta(downloadingEta, bcp47) })}
							</Text>
						) : null,
					)}
					{group(t("groups.error"), groups.error)}
					{group(t("groups.ready"), groups.ready)}
					{group(t("groups.paused"), groups.paused)}
				</>
			) : (
				grid(torrents.filter((torrent) => bucketOf(torrent) === bucket))
			)}
		</VStack>
	);
}
