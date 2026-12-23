"use client";

import { Button } from "@astryxdesign/core/Button";
import { DialogHeader } from "@astryxdesign/core/Dialog";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import type { AppRouter } from "@brotracker/backend/appRouter";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { CircleCheck, Zap } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { formatBytes } from "#/shared/lib/format";
import { trpc } from "#/shared/lib/trpc";
import { AdaptiveDialog } from "#/shared/ui/adaptive-dialog";
import { TrackerSourceBadge } from "#/shared/ui/tracker-source-badge";

import type { SeasonChoice } from "./held-seasons";

type BestRelease = NonNullable<
	inferRouterOutputs<AppRouter>["title"]["bestRelease"]
>;

/** "4K · HDR · 35.2 GB" */
function releaseFacts(release: BestRelease): string {
	return [
		release.resolution,
		release.isHdr ? "HDR" : null,
		formatBytes(release.size),
	]
		.filter(Boolean)
		.join(" · ");
}

/** Shown only when nothing keeps the rules: the best of the rest, and why not. */
function CompromiseDialog({
	release,
	isAdding,
	onDownload,
	onClose,
	onOpenTorrents,
}: {
	release: BestRelease | null;
	isAdding: boolean;
	onDownload: (release: BestRelease) => void;
	onClose: () => void;
	onOpenTorrents: () => void;
}) {
	const { t } = useTranslation("title");
	const { t: tWatchlist } = useTranslation("watchlist");

	return (
		<AdaptiveDialog
			isOpen={release !== null}
			label={t("best.compromiseTitle")}
			onOpenChange={(isOpen) => {
				if (!isOpen) onClose();
			}}
			sheetHeight="hug"
			width={520}
		>
			{release ? (
				<Layout
					content={
						<LayoutContent>
							<VStack gap={3}>
								<Text>
									{t("best.compromiseWhy", {
										reasons: release.reasons
											.map((reason) => tWatchlist(`reason.${reason}`))
											.join(", "),
									})}
								</Text>
								<VStack gap={1}>
									<Text weight="medium" wordBreak="break-word">
										{release.title}
									</Text>
									<HStack gap={2} vAlign="center" wrap="wrap">
										<TrackerSourceBadge torrentId={release.torrentId} />
										<Text hasTabularNumbers type="supporting">
											{releaseFacts(release)} ·{" "}
											{t("best.seeds", { count: release.seeds })}
										</Text>
									</HStack>
								</VStack>
							</VStack>
						</LayoutContent>
					}
					footer={
						<LayoutFooter hasDivider>
							<HStack gap={2} hAlign="end" wrap="wrap">
								<Button
									label={t("detail.toTorrents")}
									onClick={() => {
										onClose();
										onOpenTorrents();
									}}
									variant="secondary"
								/>
								<Button
									isLoading={isAdding}
									label={t("best.downloadAnyway")}
									onClick={() => onDownload(release)}
									variant="primary"
								/>
							</HStack>
						</LayoutFooter>
					}
					header={
						<DialogHeader
							onOpenChange={onClose}
							title={t("best.compromiseTitle")}
						/>
					}
				/>
			) : null}
		</AdaptiveDialog>
	);
}

/**
 * «Скачать»: finds the best release by the person's rules and starts it. Asks
 * only when nothing keeps the rules. A series asks which season first.
 */
export function DownloadBestButton({
	titleId,
	seasons,
	isPrimary,
	isFullWidth,
	onOpenTorrents,
}: {
	titleId: string;
	/** `null` for a film. */
	seasons: SeasonChoice[] | null;
	isPrimary: boolean;
	isFullWidth: boolean;
	onOpenTorrents: () => void;
}) {
	const { t } = useTranslation("title");
	const toast = useToast();
	const queryClient = useQueryClient();
	const [compromise, setCompromise] = useState<BestRelease | null>(null);

	const add = useMutation({
		...trpc.title.add.mutationOptions(),
		onError: (error) => {
			toast({ type: "error", body: error.message || t("torrents.addFailed") });
		},
	});
	const download = (release: BestRelease) =>
		add.mutate(
			{
				torrentFileUrl: release.torrentFileUrl,
				kind: release.kind,
				topicUrl: release.topicUrl,
				titleId,
			},
			{
				onSuccess: async () => {
					setCompromise(null);
					toast({ body: t("best.started", { facts: releaseFacts(release) }) });
					await Promise.all(
						[
							trpc.engine.list,
							trpc.title.get,
							trpc.title.library,
							trpc.title.statuses,
							trpc.title.waitDetails,
						].map((procedure) =>
							queryClient.invalidateQueries({ queryKey: procedure.pathKey() }),
						),
					);
				},
			},
		);

	const find = useMutation({
		mutationFn: (season: number | null) =>
			queryClient.fetchQuery(
				trpc.title.bestRelease.queryOptions(
					{ id: titleId, season },
					{ staleTime: 0 },
				),
			),
		onSuccess: (release) => {
			if (!release) {
				toast({ body: t("best.none") });
			} else if (release.isInDownloads) {
				toast({ body: t("best.already", { facts: releaseFacts(release) }) });
			} else if (release.reasons.length > 0) {
				setCompromise(release);
			} else {
				download(release);
			}
		},
		onError: (error) => {
			toast({ type: "error", body: error.message || t("best.failed") });
		},
	});

	const isBusy = find.isPending || (add.isPending && !compromise);
	const label = find.isPending
		? t("best.searching")
		: isBusy
			? t("best.adding")
			: t("best.download");
	const button = {
		icon: <Icon icon={Zap} size="sm" />,
		isDisabled: isBusy,
		label,
		variant: isPrimary ? ("primary" as const) : ("secondary" as const),
		width: isFullWidth ? "100%" : undefined,
	};
	const [onlySeason] = seasons ?? [];

	return (
		<>
			{seasons && seasons.length > 1 ? (
				<DropdownMenu
					button={button}
					items={seasons.map(({ number, isHeld }) => ({
						label: t("best.season", { season: number }),
						description: isHeld ? t("best.seasonHeld") : undefined,
						icon: isHeld ? CircleCheck : undefined,
						onClick: () => find.mutate(number),
					}))}
				/>
			) : (
				<Button
					{...button}
					onClick={() => find.mutate(onlySeason?.number ?? null)}
				/>
			)}
			<CompromiseDialog
				isAdding={add.isPending}
				onClose={() => setCompromise(null)}
				onDownload={download}
				onOpenTorrents={onOpenTorrents}
				release={compromise}
			/>
		</>
	);
}
