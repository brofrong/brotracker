"use client";

import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { LayoutFooter } from "@astryxdesign/core/Layout";
import { HStack, StackItem } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Pause, Play, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { PauseAction } from "./detailed-view";

/** Actions for the torrents picked on a phone; pinned above the navigation. */
export function PhoneSelectionBar({
	selectedIds,
	onSelectAll,
	onClose,
	onPauseAction,
	onRequestDelete,
}: {
	selectedIds: string[];
	onSelectAll: () => void;
	/** Leaves the selection mode. */
	onClose: () => void;
	onPauseAction: (action: PauseAction, ids: string[]) => Promise<void>;
	onRequestDelete: (ids: string[]) => void;
}) {
	const { t } = useTranslation("transfers");
	const isDisabled = selectedIds.length === 0;

	return (
		<LayoutFooter hasDivider padding={2}>
			<HStack gap={1} vAlign="center" width="100%" wrap="nowrap">
				<IconButton
					icon={<Icon icon={X} />}
					label={t("phone.stopSelecting")}
					onClick={onClose}
					variant="ghost"
				/>
				<StackItem className="min-w-0" size="fill">
					<Text hasTabularNumbers maxLines={1} type="label">
						{t("selection.selected", { count: selectedIds.length })}
					</Text>
				</StackItem>
				<Button
					label={t("phone.selectAll")}
					onClick={onSelectAll}
					variant="ghost"
				/>
				<IconButton
					icon={<Icon color="success" icon={Play} />}
					isDisabled={isDisabled}
					label={t("selection.resume")}
					onClick={() => void onPauseAction("resume", selectedIds)}
					variant="ghost"
				/>
				<IconButton
					icon={<Icon color="warning" icon={Pause} />}
					isDisabled={isDisabled}
					label={t("selection.pause")}
					onClick={() => void onPauseAction("pause", selectedIds)}
					variant="ghost"
				/>
				<IconButton
					icon={<Icon color="error" icon={Trash2} />}
					isDisabled={isDisabled}
					label={t("selection.delete")}
					onClick={() => onRequestDelete(selectedIds)}
					variant="ghost"
				/>
			</HStack>
		</LayoutFooter>
	);
}
