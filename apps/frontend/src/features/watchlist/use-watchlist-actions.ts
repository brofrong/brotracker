import type { DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
	CheckCheck,
	ExternalLink,
	Forward,
	Pause,
	Play,
	RefreshCw,
	SlidersHorizontal,
	Trash2,
	Undo2,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { trpc } from "#/shared/lib/trpc";
import type { WantedRelease } from "#/shared/lib/wanted-release";

import type { WatchlistItem } from "./watchlist-view";

/** Everything the page can do with a watch, by row id: a Title may still have several rows. */
export function useWatchlistActions({
	onChooseRelease,
}: {
	/** Opens the release dialog. */
	onChooseRelease: (item: WatchlistItem) => void;
}) {
	const { t } = useTranslation("watchlist");
	const toast = useToast();
	const navigate = useNavigate();
	const queryClient = useQueryClient();

	const callbacks = {
		onSuccess: () =>
			Promise.all(
				[
					trpc.title.watchlistOverview,
					trpc.title.watchlistHistory,
					trpc.title.watchlist,
					trpc.title.waitDetails,
					trpc.title.get,
				].map((procedure) =>
					queryClient.invalidateQueries({ queryKey: procedure.pathKey() }),
				),
			),
		onError: (error: { message: string }) => {
			toast({ type: "error", body: error.message });
		},
	};

	const check = useMutation({
		...trpc.title.watchlistCheck.mutationOptions(),
		...callbacks,
	});
	const remove = useMutation({
		...trpc.title.watchlistRemove.mutationOptions(),
		...callbacks,
	});
	const setState = useMutation({
		...trpc.title.watchlistSetState.mutationOptions(),
		...callbacks,
	});
	const setWanted = useMutation({
		...trpc.title.watchlistSetWanted.mutationOptions(),
		...callbacks,
	});
	const restore = useMutation({
		...trpc.title.watchlistRestore.mutationOptions(),
		...callbacks,
	});
	const finish = useMutation({
		...trpc.title.watchlistFinish.mutationOptions(),
		...callbacks,
	});
	const nextSeason = useMutation({
		...trpc.title.watchlistNextSeason.mutationOptions(),
		...callbacks,
		onSuccess: (item) => {
			// The season may be out already.
			if (item) check.mutate({ id: item.id });
			return callbacks.onSuccess();
		},
	});

	const isPending = [
		check,
		remove,
		setState,
		setWanted,
		restore,
		finish,
		nextSeason,
	].some((mutation) => mutation.isPending);

	const openTitle = (titleId: string) =>
		void navigate({ to: "/title/$id", params: { id: titleId } });

	/** A film comes back only for another release, so its rules are asked first. */
	const bringBack = (item: WatchlistItem) =>
		item.kind === "films"
			? onChooseRelease(item)
			: restore.mutate({ id: item.id });

	/** Named after what stops: a followed series, a search, or just the row. */
	const removeLabel = ({ watch }: WatchlistItem): string => {
		if (watch === "tracking" || watch === "paused") return t("menu.unfollow");
		return watch === "waiting" ? t("menu.stopWaiting") : t("menu.remove");
	};

	const togglePause = (item: WatchlistItem) =>
		setState.mutate({
			id: item.id,
			watch: item.watch === "tracking" ? "paused" : "tracking",
		});

	const menuFor = (item: WatchlistItem): DropdownMenuOption[] => {
		const { watch } = item;
		const isFollowed = watch === "tracking" || watch === "paused";
		const options: DropdownMenuOption[] = [];
		const add = (
			label: string,
			icon: typeof RefreshCw,
			onClick: () => void,
		): void => {
			options.push({ label, icon, isDisabled: isPending, onClick });
		};

		if (watch === "waiting" || isFollowed) {
			add(t("menu.checkNow"), RefreshCw, () => check.mutate({ id: item.id }));
		}
		if (watch === "waiting") {
			add(t("menu.rules"), SlidersHorizontal, () => onChooseRelease(item));
		}
		if (watch === "completed") {
			add(t("completed.restore"), Undo2, () => bringBack(item));
		}
		if (item.nextSeason !== null) {
			add(t("tracking.waitNext", { season: item.nextSeason }), Forward, () =>
				nextSeason.mutate({ id: item.id }),
			);
		}
		if (isFollowed) {
			add(
				watch === "tracking" ? t("menu.pause") : t("menu.resume"),
				watch === "tracking" ? Pause : Play,
				() => togglePause(item),
			);
		}
		if (isFollowed || watch === "downloading") {
			add(t("menu.finish"), CheckCheck, () => finish.mutate({ id: item.id }));
		}
		options.push({
			label: t("menu.open"),
			icon: ExternalLink,
			onClick: () => openTitle(item.titleId),
		});
		options.push({ type: "divider" });
		add(removeLabel(item), Trash2, () => remove.mutate({ id: item.id }));
		return options;
	};

	/** Saves the release dialog: new rules for a waiting row, a comeback for a completed film. */
	const submitWanted = async (
		item: WatchlistItem,
		wanted: WantedRelease | null,
	): Promise<boolean> => {
		try {
			await (item.watch === "completed"
				? restore.mutateAsync({ id: item.id, wanted })
				: setWanted.mutateAsync({ id: item.id, wanted }));
			// New rules are worth asking the trackers about at once.
			check.mutate({ id: item.id });
			return true;
		} catch {
			// The toast is shown by `onError`; the dialog stays open.
			return false;
		}
	};

	return {
		isPending,
		/** The watch the trackers are being asked about right now. */
		checkingId: check.isPending ? check.variables.id : null,
		menuFor,
		removeLabel,
		remove: (item: WatchlistItem) => remove.mutate({ id: item.id }),
		togglePause,
		openTitle,
		bringBack,
		submitWanted,
		check: (item: WatchlistItem) => check.mutate({ id: item.id }),
		waitNextSeason: (item: WatchlistItem) => nextSeason.mutate({ id: item.id }),
	};
}

export type WatchlistActions = ReturnType<typeof useWatchlistActions>;
