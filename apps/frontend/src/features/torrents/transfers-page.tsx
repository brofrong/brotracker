"use client";

import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Center } from "@astryxdesign/core/Center";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Layout, LayoutContent, LayoutHeader } from "@astryxdesign/core/Layout";
import { Section } from "@astryxdesign/core/Section";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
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
import { EngineBanner } from "#/shared/ui/engine-banner";

import { magnetFromPaste, torrentFilesFromDataTransfer } from "./add-entry";
import { AddTorrentDialog, type AddTorrentInitial } from "./add-torrent-dialog";
import { ColumnPicker } from "./column-picker";
import {
	DetailedView,
	type PauseAction,
	TransfersTableSkeleton,
} from "./detailed-view";
import { FilterChips, StatusChips } from "./filter-chips";
import { LinkTitleDialog, type LinkTitleTarget } from "./link-title-dialog";
import { PageFooter } from "./page-footer";
import { PageHeader } from "./page-header";
import { PlayerDialog, type PlayerTarget } from "./player-dialog";
import { SidePanel } from "./side-panel";
import { SimpleView, SimpleViewSkeleton } from "./simple-view";
import {
	applyColumns,
	applyFilters,
	type ColumnId,
	countBuckets,
	loadColumns,
	type StatusBucket,
	sumSpeeds,
	type TorrentFilters,
} from "./torrent-filters";
import { loadView, saveView, type TorrentsView } from "./view-preference";

interface PendingDelete {
	ids: string[];
	/** Set for a single torrent; bulk deletes show a count instead. */
	name: string | null;
}

/** `dragover` repeats while a drag is over the page; this long without one ends it. */
const DRAG_IDLE_MS = 600;

const TRACKER_CHIPS = ["all", "rutracker", "kinozal", "manual"] as const;
type TrackerChip = (typeof TRACKER_CHIPS)[number];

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
	const navigate = useNavigate();
	const { t } = useTranslation("transfers");

	const transferLinksQuery = useQuery({
		...trpc.title.transferLinks.queryOptions(),
		refetchInterval: 30_000,
	});

	const [transfers, setTransfers] = useState<LiveTransfer[]>([]);
	/** The torrent shown in the side panel. */
	const [selectedHash, setSelectedHash] = useState<string | null>(null);
	const [view, setView] = useState<TorrentsView>(() =>
		loadView(browserStorage()),
	);

	// Several TMDB requests per linked title and no server cache: ask rarely.
	const transferCardsQuery = useQuery({
		...trpc.title.transferCards.queryOptions(),
		enabled: view === "simple" || selectedHash !== null,
		staleTime: 30 * 60_000,
		refetchOnWindowFocus: false,
	});
	const [search, setSearch] = useState("");
	const [bucketFilter, setBucketFilter] = useState<StatusBucket>("all");
	// Kept across view switches, applied only in the detailed view.
	const [presetFilter, setPresetFilter] = useState("");
	const [trackerFilter, setTrackerFilter] = useState<TrackerChip>("all");
	const [columns, setColumns] = useState<ColumnId[]>(() =>
		loadColumns(browserStorage()),
	);
	const downloadsQuery = useQuery({
		...trpc.settings.downloads.get.queryOptions(),
		enabled: view === "detailed",
	});
	const [isLoading, setIsLoading] = useState(true);
	const [isConnected, setIsConnected] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(
		null,
	);
	const [linkTarget, setLinkTarget] = useState<LinkTitleTarget | null>(null);
	const [playTarget, setPlayTarget] = useState<PlayerTarget | null>(null);
	const [selectedKeys, setSelectedKeys] = useState<Set<string>>(
		() => new Set(),
	);

	const [isAddOpen, setIsAddOpen] = useState(false);
	const [addInitial, setAddInitial] = useState<AddTorrentInitial | null>(null);
	const [isDragging, setIsDragging] = useState(false);
	// While any dialog is open, page-level drop and paste do nothing.
	const isDialogOpen =
		isAddOpen ||
		linkTarget !== null ||
		pendingDelete !== null ||
		playTarget !== null ||
		selectedHash !== null;

	const openAdd = useCallback((initial: AddTorrentInitial | null) => {
		setAddInitial(initial);
		setIsAddOpen(true);
	}, []);

	useEffect(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const stopDragging = () => {
			clearTimeout(timer);
			setIsDragging(false);
		};
		const carriesFiles = (event: DragEvent) =>
			event.dataTransfer?.types.includes("Files") ?? false;

		const handleDragOver = (event: DragEvent) => {
			if (!carriesFiles(event)) return;
			// Without this the browser opens the dropped file instead.
			event.preventDefault();
			if (isDialogOpen) return;
			clearTimeout(timer);
			setIsDragging(true);
			timer = setTimeout(stopDragging, DRAG_IDLE_MS);
		};
		const handleDragLeave = (event: DragEvent) => {
			if (event.relatedTarget === null) stopDragging();
		};
		const handleDrop = (event: DragEvent) => {
			stopDragging();
			if (!event.dataTransfer || !carriesFiles(event)) return;
			event.preventDefault();
			const files = torrentFilesFromDataTransfer(event.dataTransfer);
			if (!isDialogOpen && files.length > 0) openAdd({ files });
		};
		const handlePaste = (event: ClipboardEvent) => {
			if (isDialogOpen) return;
			const magnet = magnetFromPaste(
				event.target,
				event.clipboardData?.getData("text") ?? "",
			);
			if (!magnet) return;
			event.preventDefault();
			openAdd({ magnet });
		};

		document.addEventListener("dragover", handleDragOver);
		document.addEventListener("dragleave", handleDragLeave);
		document.addEventListener("drop", handleDrop);
		document.addEventListener("paste", handlePaste);
		return () => {
			stopDragging();
			document.removeEventListener("dragover", handleDragOver);
			document.removeEventListener("dragleave", handleDragLeave);
			document.removeEventListener("drop", handleDrop);
			document.removeEventListener("paste", handlePaste);
		};
	}, [isDialogOpen, openAdd]);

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

	// Drop selected ids that are no longer tracked by the engine.
	useEffect(() => {
		setSelectedKeys((current) => {
			if (current.size === 0) {
				return current;
			}
			const liveIds = new Set(transfers.map((torrent) => torrent.id));
			const next = new Set([...current].filter((id) => liveIds.has(id)));
			return next.size === current.size ? current : next;
		});
	}, [transfers]);

	const isDetailed = view === "detailed";
	const presetId = isDetailed && presetFilter ? presetFilter : null;
	const tracker = isDetailed && trackerFilter !== "all" ? trackerFilter : null;
	const filters = useMemo(
		(): TorrentFilters => ({
			bucket: bucketFilter,
			search,
			presetId,
			tracker,
		}),
		[bucketFilter, search, presetId, tracker],
	);
	/** Everything but the status filter: what the status chips count. */
	const scoped = useMemo(
		() => applyFilters(transfers, { ...filters, bucket: "all" }),
		[transfers, filters],
	);
	const bucketCounts = useMemo(() => countBuckets(scoped), [scoped]);
	const visible = useMemo(
		() => applyFilters(transfers, filters),
		[transfers, filters],
	);

	const titledIds = [...selectedKeys].flatMap(
		(hash) => titleLinks?.[hash] ?? [],
	);
	const [selectedTitleId] = titledIds;
	const panelTitleId = selectedHash ? titleLinks?.[selectedHash] : undefined;
	const openSelectedTitle =
		titledIds.length === 1 && selectedTitleId
			? () =>
					void navigate({
						to: "/title/$id",
						params: { id: selectedTitleId },
					})
			: undefined;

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
		if (selectedHash !== null && deleting.has(selectedHash)) {
			setSelectedHash(null);
		}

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

	const requestDelete = (ids: string[], name: string | null) =>
		setPendingDelete({ ids, name });
	const handleColumnsChange = (next: ColumnId[]) => {
		setColumns(applyColumns(browserStorage(), next));
	};
	const isFiltered =
		search.trim().length > 0 ||
		bucketFilter !== "all" ||
		presetId !== null ||
		tracker !== null;
	const isHidden = isLoading || error !== null;

	const toolbar = (
		<LayoutHeader className="bg-body" hasDivider padding={3}>
			<VStack gap={3}>
				<PageHeader
					downloadSpeed={totals.downloadSpeed}
					onAdd={() => openAdd(null)}
					onSearchChange={setSearch}
					onViewChange={handleViewChange}
					search={search}
					uploadSpeed={totals.uploadSpeed}
					view={view}
				/>
				{isDetailed ? (
					<HStack gap={4} vAlign="center" wrap="wrap">
						<StatusChips
							bucket={bucketFilter}
							counts={bucketCounts}
							onBucketChange={setBucketFilter}
						/>
						<FilterChips
							label={t("filters.presetLabel")}
							onChange={setPresetFilter}
							options={[
								{ value: "", label: t("filters.allPresets") },
								...(downloadsQuery.data?.presets ?? []).map((preset) => ({
									value: preset.id,
									label: preset.name,
								})),
							]}
							resetValue=""
							value={presetFilter}
						/>
						<FilterChips
							label={t("filters.trackerLabel")}
							onChange={setTrackerFilter}
							options={TRACKER_CHIPS.map((item) => ({
								value: item,
								label: t(`filters.trackers.${item}`),
							}))}
							resetValue="all"
							value={trackerFilter}
						/>
						<ColumnPicker columns={columns} onChange={handleColumnsChange} />
					</HStack>
				) : null}
			</VStack>
		</LayoutHeader>
	);

	return (
		<>
			<Layout
				content={
					<LayoutContent padding={0}>
						<EngineBanner />

						{isLoading ? (
							view === "simple" ? (
								<SimpleViewSkeleton />
							) : (
								<TransfersTableSkeleton visibleColumns={columns} />
							)
						) : null}

						{error ? (
							<Section padding={4} variant="transparent">
								<Banner
									container="section"
									description={error}
									status="error"
									title={t("loadFailed")}
								/>
							</Section>
						) : null}

						{view === "detailed" ? (
							<DetailedView
								isHidden={isHidden}
								onLinkTitle={setLinkTarget}
								onOpen={setSelectedHash}
								onPauseAction={runPauseAction}
								onRequestDelete={requestDelete}
								selectedKeys={selectedKeys}
								setSelectedKeys={setSelectedKeys}
								titleLinks={titleLinks}
								torrents={visible}
								visibleColumns={columns}
							/>
						) : isHidden ? null : (
							<SimpleView
								bucket={bucketFilter}
								cards={transferCardsQuery.data?.cards}
								onBucketChange={setBucketFilter}
								onOpen={setSelectedHash}
								onPauseAction={runPauseAction}
								onPlay={(hash, fileIdx, name) =>
									setPlayTarget({ hash, fileIdx, name })
								}
								torrents={scoped}
							/>
						)}

						{!isHidden && visible.length === 0 ? (
							<EmptyState
								description={
									isFiltered ? t("emptyFilteredDescription") : undefined
								}
								title={isFiltered ? t("emptyFilteredTitle") : t("emptyTitle")}
							/>
						) : null}
					</LayoutContent>
				}
				footer={
					<PageFooter
						count={transfers.length}
						downloadSpeed={totals.downloadSpeed}
						error={error}
						isConnected={isConnected}
						onClearSelection={() => setSelectedKeys(new Set())}
						onOpenTitle={openSelectedTitle}
						onPauseAction={runPauseAction}
						onRequestDelete={requestDelete}
						selectedIds={view === "detailed" ? [...selectedKeys] : []}
						uploadSpeed={totals.uploadSpeed}
					/>
				}
				header={toolbar}
				height="fill"
			/>
			<SidePanel
				hash={selectedHash}
				onClose={() => setSelectedHash(null)}
				onPauseAction={runPauseAction}
				onPlay={(hash, fileIdx, name) => setPlayTarget({ hash, fileIdx, name })}
				onRequestDelete={requestDelete}
				title={
					selectedHash && panelTitleId
						? {
								id: panelTitleId,
								name: transferCardsQuery.data?.cards[selectedHash]?.name,
							}
						: undefined
				}
				transfer={transfers.find((item) => item.id === selectedHash)}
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
			<PlayerDialog
				onOpenChange={(open) => {
					if (!open) {
						setPlayTarget(null);
					}
				}}
				target={playTarget}
			/>
			<AddTorrentDialog
				initial={addInitial}
				onOpenChange={setIsAddOpen}
				open={isAddOpen}
			/>
			{isDragging ? (
				<Card
					className="pointer-events-none fixed inset-4 z-50 opacity-90"
					variant="blue"
				>
					<Center height="100%" width="100%">
						<Text type="large">{t("addDialog.dropHint")}</Text>
					</Center>
				</Card>
			) : null}
		</>
	);
}
