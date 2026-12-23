"use client";

import { DialogHeader } from "@astryxdesign/core/Dialog";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { queryClient, trpc } from "#/shared/lib/trpc";
import { AdaptiveDialog } from "#/shared/ui/adaptive-dialog";
import type { TitleCardData } from "#/shared/ui/title-card";

import { guessTitleQuery } from "./guess-title-query";
import { TitleSearch } from "./title-search";

export type LinkTitleTarget = { hash: string; name: string };

type Props = {
	target: LinkTitleTarget | null;
	onOpenChange: (open: boolean) => void;
};

/** Search TMDB and link a Transfer to the picked Title. */
export function LinkTitleDialog({ target, onOpenChange }: Props) {
	const { t } = useTranslation("transfers");
	const toast = useToast();
	const linkMutation = useMutation({
		...trpc.title.linkTransfer.mutationOptions(),
		onSuccess: () => {
			// Cards cost TMDB calls and go stale slowly; do not wait for them.
			void queryClient.invalidateQueries({
				queryKey: trpc.title.transferCards.queryKey(),
			});
			return queryClient.invalidateQueries({
				queryKey: trpc.title.transferLinks.queryKey(),
			});
		},
	});

	const handlePick = async (item: TitleCardData) => {
		if (!target) {
			return;
		}
		try {
			await linkMutation.mutateAsync({
				hash: target.hash,
				titleId: item.titleId,
			});
			toast({ body: t("link.linked", { name: item.name }) });
			onOpenChange(false);
		} catch (err) {
			toast({
				type: "error",
				body: err instanceof Error ? err.message : t("link.linkFailed"),
			});
		}
	};

	return (
		<AdaptiveDialog
			label={t("link.dialogTitle")}
			sheetHeight="tall"
			isOpen={target !== null}
			maxHeight="80vh"
			onOpenChange={onOpenChange}
			width={560}
		>
			{target ? (
				<Layout
					content={
						<LayoutContent>
							<TitleSearch
								initialQuery={guessTitleQuery(target.name)}
								isDisabled={linkMutation.isPending}
								key={target.hash}
								onPick={(item) => void handlePick(item)}
							/>
						</LayoutContent>
					}
					header={
						<DialogHeader
							onOpenChange={onOpenChange}
							subtitle={target.name}
							title={t("link.dialogTitle")}
						/>
					}
				/>
			) : null}
		</AdaptiveDialog>
	);
}
