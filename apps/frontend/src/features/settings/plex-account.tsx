"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LogIn, LogOut } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { plexErrorText } from "#/shared/lib/plex-error";
import { trpc, trpcClient } from "#/shared/lib/trpc";

const POLL_MS = 2_000;

/**
 * Sign-in on the Plex page in another tab. brotracker learns about it by asking,
 * and never sees the password.
 */
export function PlexAccount({
	isSignedIn,
	isLocked,
	onChanged,
}: {
	isSignedIn: boolean;
	/** The form has unsaved changes, and signing in would reload it. */
	isLocked: boolean;
	onChanged: () => void;
}) {
	const { t } = useTranslation(["settings", "common"]);
	const queryClient = useQueryClient();
	const [pending, setPending] = useState<{ pinId: number; url: string } | null>(
		null,
	);

	const start = useMutation(trpc.plex.startSignIn.mutationOptions());
	const poll = useQuery({
		queryKey: ["plex", "sign-in", pending?.pinId],
		queryFn: () =>
			trpcClient.plex.finishSignIn.mutate({ pinId: pending?.pinId ?? 0 }),
		enabled: pending !== null,
		gcTime: 0,
		refetchInterval: ({ state }) =>
			state.data?.isSignedIn || state.error ? false : POLL_MS,
		// The person is on the Plex page meanwhile.
		refetchIntervalInBackground: true,
	});
	const refresh = async () => {
		setPending(null);
		onChanged();
		await queryClient.invalidateQueries({ queryKey: trpc.plex.pathKey() });
	};
	const signOut = useMutation({
		...trpc.plex.signOut.mutationOptions(),
		onSuccess: refresh,
	});

	const isConfirmed = poll.data?.isSignedIn === true;
	useEffect(() => {
		if (isConfirmed) void refresh();
		// oxlint-disable-next-line react-hooks/exhaustive-deps -- once per confirmed sign-in
	}, [isConfirmed]);

	const signIn = async () => {
		// Opened before the request: browsers block a tab opened later than the click.
		const tab = window.open("", "_blank");
		try {
			const started = await start.mutateAsync();
			setPending(started);
			if (tab) {
				tab.opener = null;
				tab.location.href = started.url;
			}
		} catch {
			// Shown below as `start.error`.
			tab?.close();
		}
	};

	const error = start.error ?? poll.error ?? signOut.error;
	const isWaiting = pending !== null && !poll.error;
	const lockedReason = isLocked ? t("plex.account.locked") : undefined;

	return (
		<VStack gap={3} width="100%">
			<HStack gap={2} role="status" vAlign="center">
				<StatusDot
					aria-hidden
					isPulsing={isWaiting}
					label=""
					variant={isSignedIn ? "success" : isWaiting ? "accent" : "neutral"}
				/>
				<Text type="label">
					{isSignedIn
						? t("plex.account.signedIn")
						: isWaiting
							? t("plex.account.waiting")
							: t("plex.account.signedOut")}
				</Text>
			</HStack>
			{error ? (
				<Banner status="error" title={plexErrorText(error.message, t)} />
			) : null}
			<HStack gap={2} wrap="wrap">
				{isSignedIn ? (
					<Button
						icon={<Icon icon={LogOut} size="sm" />}
						isDisabled={isLocked}
						isLoading={signOut.isPending}
						label={t("plex.account.signOut")}
						onClick={() => signOut.mutate()}
						tooltip={lockedReason}
						type="button"
						variant="secondary"
					/>
				) : isWaiting ? (
					<>
						<Button
							href={pending.url}
							icon={<Icon icon="externalLink" size="sm" />}
							label={t("plex.account.openPage")}
							rel="noopener noreferrer"
							target="_blank"
							variant="secondary"
						/>
						<Button
							label={t("cancel", { ns: "common" })}
							onClick={() => setPending(null)}
							type="button"
							variant="ghost"
						/>
					</>
				) : (
					<Button
						icon={<Icon color="inherit" icon={LogIn} size="sm" />}
						isDisabled={isLocked}
						isLoading={start.isPending}
						label={t("plex.account.signIn")}
						onClick={() => void signIn()}
						tooltip={lockedReason}
						type="button"
						variant="primary"
					/>
				)}
			</HStack>
		</VStack>
	);
}
