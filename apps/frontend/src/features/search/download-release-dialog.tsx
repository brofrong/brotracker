"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { DialogHeader } from "@astryxdesign/core/Dialog";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { formatBytes } from "#/shared/lib/format";
import { trpc } from "#/shared/lib/trpc";
import { AdaptiveDialog } from "#/shared/ui/adaptive-dialog";

import { defaultFolderId } from "./default-folder";
import type { Release } from "./release-view";

/** Where to download a release; opens with the fitting folder picked. */
export function DownloadReleaseDialog({
	release,
	onClose,
}: {
	/** `null` keeps it closed. */
	release: Release | null;
	onClose: () => void;
}) {
	const { t } = useTranslation("search");
	const { t: tCommon } = useTranslation("common");
	const navigate = useNavigate();
	const toast = useToast();
	const queryClient = useQueryClient();
	const [picked, setPicked] = useState<string | null>(null);

	const foldersQuery = useQuery({
		...trpc.settings.downloads.get.queryOptions(),
		enabled: release !== null,
	});
	const folders = foldersQuery.data?.presets ?? [];
	const suggested = release ? defaultFolderId(folders, release.kind) : null;
	const folderId = picked ?? suggested;

	const addMutation = useMutation({
		...trpc.engine.add.mutationOptions(),
		onSuccess: async () => {
			toast({ body: t("dialog.added") });
			onClose();
			await queryClient.invalidateQueries({
				queryKey: trpc.engine.list.pathKey(),
			});
		},
		onError: (error) => {
			toast({
				type: "error",
				body:
					error.message === "engine_unavailable"
						? tCommon("engine.unavailableTitle")
						: error.message || t("dialog.addFailed"),
			});
		},
	});

	return (
		<AdaptiveDialog
			label={t("dialog.title")}
			sheetHeight="hug"
			isOpen={release !== null}
			onOpenChange={(isOpen) => {
				if (!isOpen) {
					onClose();
				}
			}}
			purpose="form"
			width={480}
		>
			{release ? (
				<Layout
					content={
						<LayoutContent>
							<VStack gap={4}>
								<VStack gap={1}>
									<Text display="block" weight="medium" wordBreak="break-word">
										{release.title}
									</Text>
									<Text color="secondary" hasTabularNumbers type="supporting">
										{t("dialog.meta", {
											size: formatBytes(release.size),
											seeds: release.seeds,
											leeches: release.leeches,
										})}
									</Text>
								</VStack>
								{foldersQuery.isPending ? (
									<Skeleton height={96} width="100%" />
								) : foldersQuery.isError ? (
									<Banner
										container="section"
										description={foldersQuery.error.message}
										status="error"
										title={tCommon("loadFailed")}
									/>
								) : (
									<RadioList
										label={t("dialog.folder")}
										onChange={setPicked}
										value={folderId ?? ""}
									>
										{folders.map((folder) => (
											<RadioListItem
												description={folder.relativePath}
												key={folder.id}
												label={folder.name}
												value={folder.id}
											/>
										))}
									</RadioList>
								)}
								{foldersQuery.isSuccess && suggested === null ? (
									<VStack gap={2} hAlign="start">
										<Text color="secondary" type="supporting">
											{t("dialog.noFolder", {
												kind: t(`kinds.${release.kind}`),
											})}
										</Text>
										<Button
											label={t("dialog.addFolder")}
											onClick={() =>
												void navigate({ to: "/settings/downloads" })
											}
											size="sm"
											variant="ghost"
										/>
									</VStack>
								) : null}
							</VStack>
						</LayoutContent>
					}
					footer={
						<LayoutFooter>
							<HStack gap={2} hAlign="end">
								<Button
									label={t("dialog.cancel")}
									onClick={onClose}
									variant="secondary"
								/>
								<Button
									isDisabled={folderId === null}
									isLoading={addMutation.isPending}
									label={t("dialog.download")}
									onClick={() => {
										if (folderId !== null) {
											addMutation.mutate({
												torrentFileUrl: release.torrentFileUrl,
												topicId: release.torrentId,
												presetId: folderId,
											});
										}
									}}
									variant="primary"
								/>
							</HStack>
						</LayoutFooter>
					}
					header={
						<DialogHeader onOpenChange={onClose} title={t("dialog.title")} />
					}
				/>
			) : null}
		</AdaptiveDialog>
	);
}
