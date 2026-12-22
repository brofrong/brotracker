import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Thumbnail } from "@astryxdesign/core/Thumbnail";
import { Token, type TokenColor } from "@astryxdesign/core/Token";
import { Pause, Play } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatBytes, formatEta, formatSpeed } from "#/shared/lib/format";
import {
	getTransferStatusDot,
	isTransferPaused,
	transferStateLabelKey,
	type TransferStatusDotVariant,
} from "#/shared/lib/transfer-status";
import type { LiveTransfer } from "#/shared/lib/trpc-subscription";
import { TransferProgressBar } from "#/shared/ui/transfer-progress-bar";

import type { PauseAction } from "./detailed-view";
import { bucketOf } from "./torrent-filters";
import { WatchMenu } from "./watch-menu";

/** What the card shows of the Title a torrent is linked to. */
export type TorrentTitle = { name: string; poster: string | null };

const TOKEN_COLOR: Record<TransferStatusDotVariant, TokenColor> = {
	success: "green",
	warning: "orange",
	error: "red",
	accent: "blue",
	neutral: "default",
};

export function TorrentCard({
	torrent,
	title,
	onOpen,
	onPlay,
	onPauseAction,
}: {
	torrent: LiveTransfer;
	title: TorrentTitle | undefined;
	onOpen: (hash: string) => void;
	onPlay: (hash: string, fileIdx: number, name: string) => void;
	onPauseAction: (action: PauseAction, ids: string[]) => Promise<void>;
}) {
	const { t } = useTranslation("transfers");
	const { bcp47 } = useLocale();
	const paused = isTransferPaused(torrent.stateKind);
	const pauseLabel = paused ? t("resume") : t("pause");
	const percent = torrent.progress * 100;

	return (
		<ClickableCard
			label={torrent.name}
			onClick={() => onOpen(torrent.id)}
			padding={3}
		>
			<HStack gap={3} vAlign="start" width="100%">
				<Thumbnail
					alt={title?.name ?? torrent.name}
					src={title?.poster ?? undefined}
				/>
				<StackItem className="min-w-0" size="fill">
					<VStack gap={2} width="100%">
						<VStack gap={0.5} width="100%">
							<Text
								maxLines={2}
								type="body"
								weight="medium"
								wordBreak="break-all"
							>
								{torrent.name}
							</Text>
							{title ? (
								<Text maxLines={1} type="supporting">
									{title.name}
								</Text>
							) : null}
						</VStack>
						<TransferProgressBar
							label={torrent.name}
							value={percent}
							valueLabel={t("card.downloaded", {
								done: formatBytes(Math.round(torrent.size * torrent.progress)),
								total: formatBytes(torrent.size),
							})}
							variant={percent >= 100 ? "success" : "accent"}
						/>
						{bucketOf(torrent) === "downloading" ? (
							<Text hasTabularNumbers type="supporting">
								{`↓ ${formatSpeed(torrent.downloadSpeed)} · ${formatEta(torrent.etaSeconds, bcp47)}`}
							</Text>
						) : null}
						<HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
							<Token
								color={
									TOKEN_COLOR[getTransferStatusDot(torrent.stateKind).variant]
								}
								label={t(transferStateLabelKey(torrent.stateKind))}
								size="sm"
							/>
							<HStack gap={1} vAlign="center">
								<WatchMenu
									hash={torrent.id}
									name={torrent.name}
									onPlay={(fileIdx, name) => onPlay(torrent.id, fileIdx, name)}
								/>
								<IconButton
									clickAction={() =>
										onPauseAction(paused ? "resume" : "pause", [torrent.id])
									}
									icon={
										paused ? (
											<Icon color="success" icon={Play} size="sm" />
										) : (
											<Icon color="warning" icon={Pause} size="sm" />
										)
									}
									label={pauseLabel}
									size="sm"
									tooltip={pauseLabel}
									variant="ghost"
								/>
							</HStack>
						</HStack>
					</VStack>
				</StackItem>
			</HStack>
		</ClickableCard>
	);
}
