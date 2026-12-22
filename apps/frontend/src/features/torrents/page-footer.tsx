import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { LayoutFooter } from "@astryxdesign/core/Layout";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import {
	ArrowDown,
	ArrowUp,
	Clapperboard,
	HardDrive,
	Pause,
	Play,
	Trash2,
	Wifi,
	WifiOff,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { formatBytes, formatSpeed } from "#/shared/lib/format";
import { trpc } from "#/shared/lib/trpc";

import type { PauseAction } from "./detailed-view";

const GIB = 1024 ** 3;
const DISK_FREE_WARNING_GIB = 500;
const DISK_FREE_CRITICAL_GIB = 200;

function diskFreeIconColor(freeBytes: number): "success" | "warning" | "error" {
	if (freeBytes < DISK_FREE_CRITICAL_GIB * GIB) return "error";
	if (freeBytes < DISK_FREE_WARNING_GIB * GIB) return "warning";
	return "success";
}

function diskFreeTooltip(freeBytes: number, t: TFunction<"transfers">): string {
	const amount = formatBytes(freeBytes);
	if (freeBytes < DISK_FREE_CRITICAL_GIB * GIB) {
		return t("disk.critical", { amount });
	}
	if (freeBytes < DISK_FREE_WARNING_GIB * GIB) {
		return t("disk.warning", { amount });
	}
	return t("disk.ok", { amount });
}

export function PageFooter({
	count,
	downloadSpeed,
	uploadSpeed,
	selectedIds,
	onClearSelection,
	onPauseAction,
	onRequestDelete,
	onOpenTitle,
	isConnected,
	error,
}: {
	/** Number of torrents in the whole list. */
	count: number;
	downloadSpeed: number;
	uploadSpeed: number;
	/** Selected table rows; the bulk bar replaces the summary while there are any. */
	selectedIds: string[];
	onClearSelection: () => void;
	onPauseAction: (action: PauseAction, ids: string[] | "all") => Promise<void>;
	onRequestDelete: (ids: string[], name: string | null) => void;
	/** Set when exactly one selected torrent has a title. */
	onOpenTitle: (() => void) | undefined;
	isConnected: boolean;
	error: string | null;
}) {
	const { t } = useTranslation("transfers");

	const freeSpaceQuery = useQuery({
		...trpc.engine.freeSpace.queryOptions(),
		refetchInterval: 5000,
	});
	const freeSpaceOnDisk = freeSpaceQuery.data?.freeSpaceOnDisk ?? null;

	const connectionStatus = isConnected
		? "success"
		: error
			? "error"
			: "neutral";

	const connectionLabel = isConnected
		? t("connection.live")
		: error
			? t("connection.error")
			: t("connection.none");

	const connectionTooltip = isConnected
		? t("connection.liveTooltip")
		: error
			? t("connection.errorTooltip")
			: t("connection.waitingTooltip");

	const connectionIconColor =
		connectionStatus === "success"
			? "success"
			: connectionStatus === "error"
				? "error"
				: "tertiary";

	const diskUnknown = t("disk.unknown");
	const freeSpaceTooltip =
		freeSpaceOnDisk != null ? diskFreeTooltip(freeSpaceOnDisk, t) : diskUnknown;

	const selectionBar = (
		<HStack gap={2} vAlign="center" wrap="wrap">
			<Text hasTabularNumbers type="supporting">
				{t("selection.selected", { count: selectedIds.length })}
			</Text>
			<Button
				label={t("selection.resume")}
				onClick={() => void onPauseAction("resume", selectedIds)}
				size="sm"
				icon={<Icon color="success" icon={Play} size="sm" />}
				variant="ghost"
			/>
			<Button
				label={t("selection.pause")}
				onClick={() => void onPauseAction("pause", selectedIds)}
				size="sm"
				icon={<Icon color="warning" icon={Pause} size="sm" />}
				variant="ghost"
			/>
			<Button
				isDisabled={!onOpenTitle}
				label={t("selection.openTitle")}
				onClick={onOpenTitle}
				size="sm"
				icon={<Icon icon={Clapperboard} size="sm" />}
				variant="ghost"
			/>
			<Button
				label={t("selection.delete")}
				onClick={() => onRequestDelete(selectedIds, null)}
				size="sm"
				icon={<Icon color="error" icon={Trash2} size="sm" />}
				variant="ghost"
			/>
			<Button
				label={t("selection.clear")}
				onClick={onClearSelection}
				size="sm"
				variant="ghost"
			/>
		</HStack>
	);

	const summary = (
		<HStack gap={3} vAlign="center">
			<Text hasTabularNumbers type="supporting">
				{t("summary.count", { count })}
			</Text>
			<Tooltip content={t("summary.downloadSpeed")} placement="above">
				<HStack gap={1} vAlign="center">
					<Icon
						color="accent"
						icon={ArrowDown}
						label={t("summary.downloadSpeed")}
						size="sm"
					/>
					<Text hasTabularNumbers type="supporting">
						{formatSpeed(downloadSpeed)}
					</Text>
				</HStack>
			</Tooltip>
			<Tooltip content={t("summary.uploadSpeed")} placement="above">
				<HStack gap={1} vAlign="center">
					<Icon
						color="success"
						icon={ArrowUp}
						label={t("summary.uploadSpeed")}
						size="sm"
					/>
					<Text hasTabularNumbers type="supporting">
						{formatSpeed(uploadSpeed)}
					</Text>
				</HStack>
			</Tooltip>
		</HStack>
	);

	return (
		<LayoutFooter className="bg-body" hasDivider padding={3}>
			<HStack gap={4} hAlign="between" vAlign="center" wrap="wrap">
				<HStack gap={3} vAlign="center" wrap="wrap">
					{freeSpaceOnDisk != null ? (
						<Tooltip content={freeSpaceTooltip} placement="above">
							<HStack gap={1.5} vAlign="center">
								<Icon
									color={diskFreeIconColor(freeSpaceOnDisk)}
									icon={HardDrive}
									label={freeSpaceTooltip}
									size="sm"
								/>
								<Text hasTabularNumbers type="supporting">
									{formatBytes(freeSpaceOnDisk)}
								</Text>
							</HStack>
						</Tooltip>
					) : (
						<Tooltip content={diskUnknown} placement="above">
							<Icon
								color="tertiary"
								icon={HardDrive}
								label={diskUnknown}
								size="sm"
							/>
						</Tooltip>
					)}
					<HStack gap={1} vAlign="center">
						<IconButton
							clickAction={() => onPauseAction("pause", "all")}
							icon={<Icon color="warning" icon={Pause} size="sm" />}
							label={t("pauseAll")}
							size="sm"
							tooltip={t("pauseAll")}
							variant="ghost"
						/>
						<IconButton
							clickAction={() => onPauseAction("resume", "all")}
							icon={<Icon color="success" icon={Play} size="sm" />}
							label={t("resumeAll")}
							size="sm"
							tooltip={t("resumeAll")}
							variant="ghost"
						/>
					</HStack>
					{selectedIds.length > 0 ? selectionBar : summary}
				</HStack>
				<Tooltip content={connectionTooltip} placement="above">
					<Icon
						color={connectionIconColor}
						icon={isConnected ? Wifi : WifiOff}
						label={connectionLabel}
						size="sm"
					/>
				</Tooltip>
			</HStack>
		</LayoutFooter>
	);
}
