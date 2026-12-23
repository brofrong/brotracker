"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Center } from "@astryxdesign/core/Center";
import type { DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutHeader } from "@astryxdesign/core/Layout";
import { Section } from "@astryxdesign/core/Section";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Clapperboard, Link2, Trash2 } from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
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
import { DeleteDialog } from "./delete-dialog";
import {
	DetailedView,
	type PauseAction,
	TransfersTableSkeleton,
} from "./detailed-view";
import { DiskFree } from "./disk-free";
import { FilterChips, StatusChips } from "./filter-chips";
import { GlobalLimitControl } from "./global-limit-control";
import { LinkTitleDialog, type LinkTitleTarget } from "./link-title-dialog";
import { PageFooter } from "./page-footer";
import { PageHeader } from "./page-header";
import { PhoneFiltersSheet } from "./phone-filters-sheet";
import { PhoneSelectionBar } from "./phone-selection-bar";
import { PhoneToolbar } from "./phone-toolbar";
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
	visibleSelection,
} from "./torrent-filters";
import { DEFAULT_SORT, sortTorrents, type TorrentSort } from "./torrent-sort";
import { loadView, saveView, type TorrentsView } from "./view-preference";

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
	const { bcp47 } = useLocale();
	const { isMobile } = useAppShellMobile();

	const transferLinksQuery = useQuery({
		...trpc.title.transferLinks.queryOptions(),
		refetchInterval: 30_000,
	});

	const [transfers, setTransfers] = useState<LiveTransfer[]>([]);
	/** The torrent shown in the side panel. */
	const [selectedHash, setSelectedHash] = useState<string | null>(null);
	const [savedView, setView] = useState<TorrentsView>(() =>
		loadView(browserStorage()),
	);
	// The table needs a wide screen. On a phone the cards take over its filters,
	// sorting, row actions and selection; the saved choice waits for a desktop.
	const view = isMobile ? "simple" : savedView;
	const hasAllFilters = isMobile || view === "detailed";
	const [phoneSort, setPhoneSort] = useState<TorrentSort>(DEFAULT_SORT);
	const [isFiltersOpen, setIsFiltersOpen] = useState(false);
	const [isSelecting, setIsSelecting] = useState(false);

	// Several TMDB requests per linked title and no server cache: ask rarely.
	const transferCardsQuery = useQuery({
		...trpc.title.transferCards.queryOptions(),
		enabled: view === "simple" || selectedHash !== null,
		staleTime: 30 * 60_000,
		refetchOnWindowFocus: false,
	});
	const [search, setSearch] = useState("");
	const [bucketFilter, setBucketFilter] = useState<StatusBucket>("all");
	// Kept across view switches, applied only where their chips are shown.
	const [presetFilter, setPresetFilter] = useState("");
	const [trackerFilter, setTrackerFilter] = useState<TrackerChip>("all");
	const [columns, setColumns] = useState<ColumnId[]>(() =>
		loadColumns(browserStorage()),
	);
	const downloadsQuery = useQuery({
		...trpc.settings.downloads.get.queryOptions(),
		enabled: hasAllFilters,
	});
	const [isLoading, setIsLoading] = useState(true);
	const [isConnected, setIsConnected] = useState(false);
	const [error, setError] = useState<string | null>(null);
	/** Torrents the delete dialog is asking about; empty while it is closed. */
	const [deleteTargets, setDeleteTargets] = useState<LiveTransfer[]>([]);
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
		deleteTargets.length > 0 ||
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
	const presetId = hasAllFilters && presetFilter ? presetFilter : null;
	const tracker =
		hasAllFilters && trackerFilter !== "all" ? trackerFilter : null;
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

	const selectedIds = visibleSelection(selectedKeys, visible);
	const titledIds = selectedIds.flatMap((hash) => titleLinks?.[hash] ?? []);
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

	const handleConfirmDelete = async (deleteFiles: boolean) => {
		const ids = deleteTargets.map((target) => target.id);
		const snapshot = transfers;
		const deleting = new Set(ids);
		setTransfers((current) =>
			current.filter((transfer) => !deleting.has(transfer.id)),
		);
		setDeleteTargets([]);
		if (selectedHash !== null && deleting.has(selectedHash)) {
			setSelectedHash(null);
		}

		try {
			if (ids.length === 1 && ids[0]) {
				await deleteMutation.mutateAsync({ id: ids[0], deleteFiles });
				toast({ body: t(deleteFiles ? "deleted" : "deletedKeepFiles") });
			} else {
				await deleteManyMutation.mutateAsync({ ids, deleteFiles });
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

	const requestDelete = (ids: string[]) => {
		const wanted = new Set(ids);
		setDeleteTargets(transfers.filter((torrent) => wanted.has(torrent.id)));
	};
	const handleColumnsChange = (next: ColumnId[]) => {
		setColumns(applyColumns(browserStorage(), next));
	};
	const isFiltered =
		search.trim().length > 0 ||
		bucketFilter !== "all" ||
		presetId !== null ||
		tracker !== null;
	const isHidden = isLoading || error !== null;

	const filterRows = [
		{
			label: t("filters.presetLabel"),
			chips: (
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
			),
		},
		{
			label: t("filters.trackerLabel"),
			chips: (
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
			),
		},
	];

	const stopSelecting = () => {
		setIsSelecting(false);
		setSelectedKeys(new Set());
	};
	const cardMenu = (torrent: LiveTransfer): DropdownMenuOption[] => {
		const titleId = titleLinks?.[torrent.id];
		return [
			...(titleId
				? [
						{
							id: "open-title",
							label: t("menu.openTitle"),
							icon: <Icon icon={Clapperboard} size="sm" />,
							onClick: () =>
								void navigate({ to: "/title/$id", params: { id: titleId } }),
						},
					]
				: []),
			{
				id: "link-title",
				label: titleId ? t("menu.relinkTitle") : t("menu.linkTitle"),
				icon: <Icon icon={Link2} size="sm" />,
				onClick: () => setLinkTarget({ hash: torrent.id, name: torrent.name }),
			},
			{ type: "divider" },
			{
				id: "delete",
				label: t("deleteTooltip"),
				icon: <Icon color="error" icon={Trash2} size="sm" />,
				onClick: () => requestDelete([torrent.id]),
			},
		];
	};
	const phoneProps = {
		summary: (
			<HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
				<GlobalLimitControl
					downloadSpeed={totals.downloadSpeed}
					uploadSpeed={totals.uploadSpeed}
				/>
				<DiskFree />
			</HStack>
		),
		menuFor: cardMenu,
		selectedKeys: isSelecting ? selectedKeys : null,
		onToggleSelected: (hash: string) =>
			setSelectedKeys((current) => {
				const next = new Set(current);
				if (!next.delete(hash)) next.add(hash);
				return next;
			}),
	};

	const phoneToolbar = (
		<PhoneToolbar
			filterCount={
				[
					phoneSort !== DEFAULT_SORT,
					presetId !== null,
					tracker !== null,
				].filter(Boolean).length
			}
			onAdd={() => openAdd(null)}
			onOpenFilters={() => setIsFiltersOpen(true)}
			onPauseAction={runPauseAction}
			onSearchChange={setSearch}
			onSelect={() => setIsSelecting(true)}
			search={search}
		/>
	);
	const toolbar = (
		<LayoutHeader hasDivider padding={3}>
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
						{filterRows.map(({ label, chips }) => (
							<Fragment key={label}>{chips}</Fragment>
						))}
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
								phone={isMobile ? phoneProps : undefined}
								torrents={
									isMobile ? sortTorrents(scoped, phoneSort, bcp47) : scoped
								}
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
					isMobile ? (
						isSelecting ? (
							<PhoneSelectionBar
								onClose={stopSelecting}
								onPauseAction={runPauseAction}
								onRequestDelete={requestDelete}
								onSelectAll={() =>
									setSelectedKeys(new Set(visible.map((item) => item.id)))
								}
								selectedIds={selectedIds}
							/>
						) : undefined
					) : (
						<PageFooter
							count={transfers.length}
							downloadSpeed={totals.downloadSpeed}
							error={error}
							isConnected={isConnected}
							onClearSelection={() => setSelectedKeys(new Set())}
							onOpenTitle={openSelectedTitle}
							onPauseAction={runPauseAction}
							onRequestDelete={requestDelete}
							selectedIds={view === "detailed" ? selectedIds : []}
							uploadSpeed={totals.uploadSpeed}
						/>
					)
				}
				header={isMobile ? phoneToolbar : toolbar}
				height="fill"
			/>
			{isMobile ? (
				<PhoneFiltersSheet
					filters={filterRows}
					isOpen={isFiltersOpen}
					onOpenChange={setIsFiltersOpen}
					onReset={() => {
						setPhoneSort(DEFAULT_SORT);
						setPresetFilter("");
						setTrackerFilter("all");
					}}
					onSortChange={setPhoneSort}
					resultCount={visible.length}
					sort={phoneSort}
				/>
			) : null}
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
			<DeleteDialog
				onConfirm={(deleteFiles) => void handleConfirmDelete(deleteFiles)}
				onOpenChange={(open) => {
					if (!open) {
						setDeleteTargets([]);
					}
				}}
				targets={deleteTargets}
				titleLinks={titleLinks}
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
