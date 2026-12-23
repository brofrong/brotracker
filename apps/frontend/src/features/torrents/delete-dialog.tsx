"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { DialogHeader } from "@astryxdesign/core/Dialog";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { formatBytes } from "#/shared/lib/format";
import type { LiveTransfer } from "#/shared/lib/trpc-subscription";
import { AdaptiveDialog } from "#/shared/ui/adaptive-dialog";

import { freedBytes, hasLinkedTitle } from "./delete-targets";

type Props = {
	/** The torrents to delete; the dialog is open while there are any. */
	targets: LiveTransfer[];
	titleLinks: Record<string, string> | undefined;
	onConfirm: (deleteFiles: boolean) => void;
	onOpenChange: (open: boolean) => void;
};

/** Delete one or several Transfers, keeping or removing their files. */
export function DeleteDialog({ targets, onOpenChange, ...props }: Props) {
	const { t } = useTranslation("transfers");
	return (
		<AdaptiveDialog
			label={t("deleteDialog.action")}
			sheetHeight="hug"
			isOpen={targets.length > 0}
			onOpenChange={onOpenChange}
			purpose="form"
			width={480}
		>
			{targets.length > 0 ? (
				<DeleteForm onOpenChange={onOpenChange} targets={targets} {...props} />
			) : null}
		</AdaptiveDialog>
	);
}

/** Mounted only while open, so the choice starts at «keep files» every time. */
function DeleteForm({ targets, titleLinks, onConfirm, onOpenChange }: Props) {
	const { t } = useTranslation("transfers");
	const [mode, setMode] = useState<"keep" | "remove">("keep");
	const [first] = targets;

	return (
		<Layout
			content={
				<LayoutContent>
					<VStack gap={3}>
						<RadioList
							isLabelHidden
							label={t("deleteDialog.modeLabel")}
							onChange={(value) => setMode(value as "keep" | "remove")}
							value={mode}
						>
							<RadioListItem label={t("deleteDialog.keepFiles")} value="keep" />
							<RadioListItem
								label={t("deleteDialog.withFiles", {
									size: formatBytes(freedBytes(targets)),
								})}
								value="remove"
							/>
						</RadioList>
						{hasLinkedTitle(targets, titleLinks) ? (
							<Banner status="info" title={t("deleteDialog.linkedNote")} />
						) : null}
					</VStack>
				</LayoutContent>
			}
			footer={
				<LayoutFooter>
					<HStack gap={2} hAlign="end">
						<Button
							label={t("deleteDialog.cancel")}
							onClick={() => onOpenChange(false)}
							variant="secondary"
						/>
						<Button
							label={t("deleteDialog.action")}
							onClick={() => onConfirm(mode === "remove")}
							variant="destructive"
						/>
					</HStack>
				</LayoutFooter>
			}
			header={
				<DialogHeader
					onOpenChange={onOpenChange}
					subtitle={targets.length === 1 ? first?.name : undefined}
					title={
						targets.length === 1
							? t("deleteDialog.title")
							: t("deleteDialog.titleMany", { count: targets.length })
					}
				/>
			}
		/>
	);
}
