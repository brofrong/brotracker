import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatEta } from "#/shared/lib/format";
import { TRANSFER_BUCKETS } from "#/shared/lib/transfer-status";
import type { LiveTransfer } from "#/shared/lib/trpc-subscription";

import type { PauseAction } from "./detailed-view";
import { TorrentCard, type TorrentTitle } from "./torrent-card";
import {
	bucketOf,
	countBuckets,
	maxEta,
	type StatusBucket,
} from "./torrent-filters";

/** One column on a phone, two where both fit. */
const COLUMNS = { minWidth: 340, max: 2 };
const SKELETON_CARD_COUNT = 6;
const STATUS_CHIPS: readonly StatusBucket[] = ["all", ...TRANSFER_BUCKETS];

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
}) {
	const { t } = useTranslation("transfers");
	const { bcp47 } = useLocale();
	const [isSeedingOpen, setIsSeedingOpen] = useState(false);

	const counts = countBuckets(torrents);
	const inBucket = (item: StatusBucket) =>
		torrents.filter((torrent) => bucketOf(torrent) === item);
	const downloading = inBucket("downloading");
	const ready = inBucket("ready");
	const seeding = inBucket("seeding");
	const downloadingEta = maxEta(downloading);
	const shows = (item: StatusBucket) => bucket === "all" || bucket === item;

	const grid = (items: LiveTransfer[]) => (
		<Grid columns={COLUMNS} gap={3}>
			{items.map((torrent) => (
				<TorrentCard
					key={torrent.id}
					onOpen={onOpen}
					onPauseAction={onPauseAction}
					onPlay={onPlay}
					title={cards?.[torrent.id]}
					torrent={torrent}
				/>
			))}
		</Grid>
	);

	const heading = (label: string, aside?: ReactNode) => (
		<HStack gap={2} vAlign="center" wrap="wrap">
			<Heading level={2}>{label}</Heading>
			{aside}
		</HStack>
	);

	return (
		<VStack gap={4} padding={3} width="100%">
			<HStack gap={2} wrap="wrap">
				{STATUS_CHIPS.map((item) => (
					<ToggleButton
						isPressed={bucket === item}
						key={item}
						label={`${t(`chips.${item}`)} ${counts[item]}`}
						// Pressing the active chip again goes back to everything.
						onPressedChange={(isPressed) =>
							onBucketChange(isPressed ? item : "all")
						}
						size="sm"
					/>
				))}
			</HStack>

			{shows("downloading") && downloading.length > 0 ? (
				<VStack gap={3} width="100%">
					{heading(
						t("groups.downloading"),
						downloadingEta ? (
							<Text hasTabularNumbers type="supporting">
								{t("groups.eta", { eta: formatEta(downloadingEta, bcp47) })}
							</Text>
						) : null,
					)}
					{grid(downloading)}
				</VStack>
			) : null}

			{shows("ready") && ready.length > 0 ? (
				<VStack gap={3} width="100%">
					{heading(t("groups.ready"))}
					{grid(ready)}
				</VStack>
			) : null}

			{bucket === "all" && seeding.length > 0 ? (
				<Collapsible
					isOpen={isSeedingOpen}
					onOpenChange={setIsSeedingOpen}
					trigger={heading(t("groups.seeding"))}
				>
					{/* Closed, the cards are not mounted at all. */}
					{isSeedingOpen ? grid(seeding) : null}
				</Collapsible>
			) : null}

			{/* Picking the chip is asking to see them, so no collapsing here. */}
			{bucket === "seeding" && seeding.length > 0 ? (
				<VStack gap={3} width="100%">
					{heading(t("groups.seeding"))}
					{grid(seeding)}
				</VStack>
			) : null}

			{bucket === "paused" || bucket === "error"
				? grid(inBucket(bucket))
				: null}
		</VStack>
	);
}
