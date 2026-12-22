"use client";

import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import {
	getOptimisticStartedState,
	getOptimisticStoppedState,
} from "#/shared/lib/transfer-status";
import { handleTrpcUnauthorized, trpc } from "#/shared/lib/trpc";
import {
	type LiveTransfer,
	subscribeToTransferUpdates,
} from "#/shared/lib/trpc-subscription";

import { DetailedView, type PauseAction } from "./detailed-view";
import { LinkTitleDialog, type LinkTitleTarget } from "./link-title-dialog";
import { PageHeader } from "./page-header";
import { type StatusBucket, sumSpeeds } from "./torrent-filters";
import { loadView, saveView, type TorrentsView } from "./view-preference";

interface PendingDelete {
	ids: string[];
	/** Set for a single torrent; bulk deletes show a count instead. */
	name: string | null;
}

/** `window.localStorage`, or null where even reading the property is forbidden. */
function browserStorage(): Storage | null {
	try {
		return typeof window === "undefined" ? null : window.localStorage;
	} catch {
		return null;
	}
}

export function TransfersPage() {
	const toast = useToast();
	const { t } = useTranslation("transfers");

	const transferLinksQuery = useQuery({
		...trpc.title.transferLinks.queryOptions(),
		refetchInterval: 30_000,
	});

	const [transfers, setTransfers] = useState<LiveTransfer[]>([]);
	const [view, setView] = useState<TorrentsView>(() =>
		loadView(browserStorage()),
	);
	const [search, setSearch] = useState("");
	const [bucketFilter, setBucketFilter] = useState<StatusBucket>("all");
	const [isLoading, setIsLoading] = useState(true);
	const [isConnected, setIsConnected] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(
		null,
	);
	const [linkTarget, setLinkTarget] = useState<LinkTitleTarget | null>(null);

	const pauseMutation = useMutation({
		...trpc.engine.pause.mutationOptions(),
	});
	const pauseManyMutation = useMutation({
		...trpc.engine.pauseMany.mutationOptions(),
	});
	const pauseAllMutation = useMutation({
		...trpc.engine.pauseAll.mutationOptions(),
	});
	const resumeMutation = useMutation({
		...trpc.engine.resume.mutationOptions(),
	});
	const resumeManyMutation = useMutation({
		...trpc.engine.resumeMany.mutationOptions(),
	});
	const resumeAllMutation = useMutation({
		...trpc.engine.resumeAll.mutationOptions(),
	});
	const deleteMutation = useMutation({
		...trpc.engine.delete.mutationOptions(),
	});
	const deleteManyMutation = useMutation({
		...trpc.engine.deleteMany.mutationOptions(),
	});

	const titleLinks = transferLinksQuery.data?.links;

	useEffect(() => {
		setIsLoading(true);
		const subscription = subscribeToTransferUpdates({
			onData(data) {
				setTransfers(data);
				setIsLoading(false);
				setIsConnected(true);
				setError(null);
			},
			onError(err) {
				if (handleTrpcUnauthorized(err)) {
					return;
				}
				setIsLoading(false);
				setIsConnected(false);
				setError(err.message);
			},
		});

		return () => {
			subscription.unsubscribe();
			setIsConnected(false);
		};
	}, []);

	const totals = useMemo(() => sumSpeeds(transfers), [transfers]);

	/**
	 * Optimistically pause/resume `ids` (or every torrent), then call the engine;
	 * rolls back to the snapshot and toasts on failure.
	 */
	const runPauseAction = async (action: PauseAction, ids: string[] | "all") => {
		const snapshot = transfers;
		const targets = ids === "all" ? null : new Set(ids);

		setTransfers((current) =>
			current.map((transfer) => {
				if (targets && !targets.has(transfer.id)) {
					return transfer;
				}
				const stateKind =
					action === "pause"
						? getOptimisticStoppedState(transfer)
						: getOptimisticStartedState(transfer);
				return {
					...transfer,
					stateKind: stateKind as LiveTransfer["stateKind"],
					...(action === "pause" ? { downloadSpeed: 0, uploadSpeed: 0 } : {}),
				};
			}),
		);

		try {
			if (ids === "all") {
				await (action === "pause"
					? pauseAllMutation.mutateAsync()
					: resumeAllMutation.mutateAsync());
			} else if (ids.length === 1 && ids[0]) {
				await (action === "pause"
					? pauseMutation.mutateAsync({ id: ids[0] })
					: resumeMutation.mutateAsync({ id: ids[0] }));
			} else {
				await (action === "pause"
					? pauseManyMutation.mutateAsync({ ids })
					: resumeManyMutation.mutateAsync({ ids }));
			}
		} catch (err) {
			setTransfers(snapshot);
			const fallback =
				ids === "all"
					? action === "pause"
						? t("pauseAllFailed")
						: t("resumeAllFailed")
					: ids.length > 1
						? action === "pause"
							? t("selection.pauseFailed")
							: t("selection.resumeFailed")
						: action === "pause"
							? t("pauseFailed")
							: t("resumeFailed");
			toast({
				type: "error",
				body: err instanceof Error ? err.message : fallback,
			});
		}
	};

	const handleConfirmDelete = async () => {
		if (!pendingDelete) {
			return;
		}

		const { ids } = pendingDelete;
		const snapshot = transfers;
		const deleting = new Set(ids);
		setTransfers((current) =>
			current.filter((transfer) => !deleting.has(transfer.id)),
		);
		setPendingDelete(null);

		try {
			if (ids.length === 1 && ids[0]) {
				await deleteMutation.mutateAsync({ id: ids[0] });
				toast({ body: t("deleted") });
			} else {
				await deleteManyMutation.mutateAsync({ ids });
				toast({ body: t("selection.deleted", { count: ids.length }) });
			}
		} catch (err) {
			setTransfers(snapshot);
			toast({
				type: "error",
				body:
					err instanceof Error
						? err.message
						: ids.length > 1
							? t("selection.deleteFailed")
							: t("deleteFailed"),
			});
		}
	};

	const handleViewChange = (next: TorrentsView) => {
		setView(next);
		saveView(browserStorage(), next);
	};

	const header = (
		<PageHeader
			downloadSpeed={totals.downloadSpeed}
			onSearchChange={setSearch}
			onViewChange={handleViewChange}
			search={search}
			uploadSpeed={totals.uploadSpeed}
			view={view}
		/>
	);

	return (
		<>
			{/* Both views show the table until the simple view exists. */}
			<DetailedView
				bucket={bucketFilter}
				error={error}
				header={header}
				isConnected={isConnected}
				isLoading={isLoading}
				onBucketChange={setBucketFilter}
				onLinkTitle={setLinkTarget}
				onPauseAction={runPauseAction}
				onRequestDelete={(ids, name) => setPendingDelete({ ids, name })}
				search={search}
				titleLinks={titleLinks}
				torrents={transfers}
			/>
			<AlertDialog
				actionLabel={t("deleteDialog.action")}
				cancelLabel={t("deleteDialog.cancel")}
				description={
					pendingDelete
						? pendingDelete.name !== null
							? t("deleteDialog.description", { name: pendingDelete.name })
							: t("selection.deleteDialogDescription", {
									count: pendingDelete.ids.length,
								})
						: ""
				}
				isActionLoading={
					deleteMutation.isPending || deleteManyMutation.isPending
				}
				isOpen={pendingDelete !== null}
				onAction={handleConfirmDelete}
				onOpenChange={(open) => {
					if (!open) {
						setPendingDelete(null);
					}
				}}
				title={
					pendingDelete && pendingDelete.name === null
						? t("selection.deleteDialogTitle")
						: t("deleteDialog.title")
				}
			/>
			<LinkTitleDialog
				onOpenChange={(open) => {
					if (!open) {
						setLinkTarget(null);
					}
				}}
				target={linkTarget}
			/>
		</>
	);
}
