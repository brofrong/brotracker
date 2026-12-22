"use client";

import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { useToast } from "@astryxdesign/core/Toast";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { queryClient, trpc } from "#/shared/lib/trpc";

import { readyPlayableFiles } from "./watch-files";

/** While nothing is ready, how often to look again so the button re-enables. */
const NOT_READY_POLL_MS = 5000;

type Props = {
	hash: string;
	name: string;
	onPlay: (fileIdx: number, name: string) => void;
};

export function WatchMenu({ hash, name, onPlay }: Props) {
	const { t } = useTranslation(["transfers", "common"]);
	const toast = useToast();
	const [isOpen, setIsOpen] = useState(false);
	const [isLoading, setIsLoading] = useState(false);
	const [isRequested, setIsRequested] = useState(false);
	/** Read after the fetch: the user may have dismissed the menu meanwhile. */
	const isOpenRef = useRef(false);

	const detailOptions = trpc.engine.detail.queryOptions({ id: hash });
	const detail = useQuery({
		...detailOptions,
		enabled: isRequested,
		refetchInterval: (query) =>
			query.state.data !== undefined &&
			readyPlayableFiles(query.state.data?.files ?? []).length === 0
				? NOT_READY_POLL_MS
				: false,
	});
	const files = readyPlayableFiles(detail.data?.files ?? []);
	const isNothingReady =
		isRequested && detail.data !== undefined && files.length === 0;

	const showError = (error: unknown) => {
		toast({
			type: "error",
			body:
				error instanceof Error && error.message === "engine_unavailable"
					? t("common:engine.unavailableTitle")
					: t("watch.failed"),
		});
	};

	const setMenuOpen = (next: boolean) => {
		isOpenRef.current = next;
		setIsOpen(next);
	};

	// The trigger shows the menu at once, so it opens with a loading row and
	// closes again when there is nothing to choose between.
	const handleOpenChange = async (next: boolean) => {
		setMenuOpen(next);
		if (!next) return;
		setIsLoading(true);
		try {
			const data = await queryClient.fetchQuery({
				...detailOptions,
				staleTime: 0,
			});
			setIsRequested(true);
			if (!isOpenRef.current) return;
			const ready = readyPlayableFiles(data?.files ?? []);
			if (ready.length > 1) return;
			setMenuOpen(false);
			const [only] = ready;
			if (only) onPlay(only.index, only.path.at(-1) ?? name);
		} catch (error) {
			setMenuOpen(false);
			showError(error);
		} finally {
			setIsLoading(false);
		}
	};

	/** Signed links expire, so one is made for every click. */
	const downloadPlaylist = async () => {
		try {
			const { url } = await queryClient.fetchQuery({
				...trpc.engine.playlistLink.queryOptions({ id: hash }),
				staleTime: 0,
				gcTime: 0,
			});
			// Served as an attachment, so this downloads without leaving the page.
			window.location.assign(url);
		} catch (error) {
			showError(error);
		}
	};

	const episodes = [
		...files.map((file) => ({
			id: String(file.index),
			label: file.path.at(-1) ?? name,
			description: file.path.slice(0, -1).join("/") || undefined,
			onClick: () => onPlay(file.index, file.path.at(-1) ?? name),
		})),
		{ type: "divider" as const },
		{
			id: "playlist",
			label: t("watch.playlist"),
			onClick: () => void downloadPlaylist(),
		},
	];

	return (
		<DropdownMenu
			button={{
				label: t("watch.button"),
				size: "sm",
				isDisabled: isNothingReady,
				tooltip: isNothingReady ? t("watch.noFiles") : undefined,
			}}
			isMenuOpen={isOpen}
			items={
				isLoading
					? [{ id: "loading", label: t("watch.loading"), isDisabled: true }]
					: episodes
			}
			onOpenChange={(next) => void handleOpenChange(next)}
		/>
	);
}
