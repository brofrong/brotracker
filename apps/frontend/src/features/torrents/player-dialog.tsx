"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { useToast } from "@astryxdesign/core/Toast";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { getAuthBaseURL } from "#/shared/lib/auth-client";
import { queryClient, trpc } from "#/shared/lib/trpc";

export type PlayerTarget = { hash: string; fileIdx: number; name: string };

type Props = {
	target: PlayerTarget | null;
	onOpenChange: (open: boolean) => void;
};

export function PlayerDialog({ target, onOpenChange }: Props) {
	return (
		<Dialog
			isOpen={target !== null}
			maxHeight="90dvh"
			onOpenChange={onOpenChange}
			width={960}
		>
			{target ? (
				<Player
					key={`${target.hash}:${target.fileIdx}`}
					onOpenChange={onOpenChange}
					target={target}
				/>
			) : null}
		</Dialog>
	);
}

function Player({
	target,
	onOpenChange,
}: {
	target: PlayerTarget;
	onOpenChange: (open: boolean) => void;
}) {
	const { t } = useTranslation(["transfers", "common"]);
	const toast = useToast();
	const [hasVideoError, setHasVideoError] = useState(false);

	/** Signed links expire, so one is made for every click. */
	const fetchLink = () =>
		queryClient.fetchQuery({
			...trpc.engine.streamLink.queryOptions({
				id: target.hash,
				fileIdx: target.fileIdx,
			}),
			staleTime: 0,
			gcTime: 0,
		});

	const openInVlc = async () => {
		try {
			window.location.assign((await fetchLink()).vlcUrl);
		} catch {
			toast({ type: "error", body: t("player.linkFailed") });
		}
	};

	const copyLink = async () => {
		let url: string;
		try {
			({ url } = await fetchLink());
		} catch {
			toast({ type: "error", body: t("player.linkFailed") });
			return;
		}
		try {
			await navigator.clipboard.writeText(url);
			toast({ body: t("player.copied") });
		} catch {
			toast({ type: "error", body: t("player.copyFailed") });
		}
	};

	return (
		<Layout
			content={
				<LayoutContent>
					<VStack gap={3} width="100%">
						{hasVideoError ? (
							<Banner status="error" title={t("player.cannotPlay")} />
						) : null}
						{/* Torrent files come without caption tracks. */}
						{/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
						<video
							autoPlay
							className="max-h-[60dvh] w-full"
							controls
							onError={() => setHasVideoError(true)}
							// Same origin in prod; the session cookie authorises it.
							src={`${getAuthBaseURL()}/api/stream/${target.hash}/${target.fileIdx}`}
						/>
					</VStack>
				</LayoutContent>
			}
			footer={
				<LayoutFooter>
					<HStack gap={2} hAlign="end" wrap="wrap">
						<Button label={t("player.copyLink")} clickAction={copyLink} />
						<Button
							clickAction={openInVlc}
							label={t("player.openVlc")}
							variant={hasVideoError ? "primary" : "secondary"}
						/>
					</HStack>
				</LayoutFooter>
			}
			header={<DialogHeader onOpenChange={onOpenChange} title={target.name} />}
		/>
	);
}
