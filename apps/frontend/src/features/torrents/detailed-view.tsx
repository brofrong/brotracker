"use client";

import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Link } from "@astryxdesign/core/Link";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import {
	pixel,
	proportional,
	resolveContextActions,
	Table,
	type TableColumn,
	type TableContextAction,
	type TablePlugin,
	useTableColumnResize,
	useTableSelection,
	useTableSelectionState,
} from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import { Link as RouterLink, useNavigate } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { Clapperboard, Link2, Pause, Play, Trash2 } from "lucide-react";
import {
	type ComponentPropsWithoutRef,
	type Dispatch,
	forwardRef,
	type ReactNode,
	type SetStateAction,
	useEffect,
	useLayoutEffect,
	useMemo,
	useState,
} from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import {
	formatAddedOn,
	formatBytes,
	formatEta,
	formatProgress,
	formatSpeed,
} from "#/shared/lib/format";
import {
	getTransferStatusDot,
	isTransferPaused,
	transferStateLabelKey,
} from "#/shared/lib/transfer-status";
import type { LiveTransfer } from "#/shared/lib/trpc-subscription";

import type { LinkTitleTarget } from "./link-title-dialog";
import { type ColumnId, visibleSelection } from "./torrent-filters";

export type PauseAction = "pause" | "resume";

type SortKey =
	| "name"
	| "state"
	| "progress"
	| "size"
	| "downloadSpeed"
	| "uploadSpeed"
	| "eta"
	| "addedOn"
	| "savePath";

type SortDirection = "asc" | "desc";

interface TransferRow extends Record<string, unknown> {
	id: string;
	name: string;
	stateKind: string;
	stateLabel: string;
	progress: number;
	size: number;
	downloadSpeed: number;
	uploadSpeed: number;
	etaSeconds: number | null;
	addedOn: number;
	savePath: string;
	titleId: string | null;
}

function toTransferRow(
	transfer: LiveTransfer,
	t: TFunction<"transfers">,
	titleId: string | null,
): TransferRow {
	return {
		id: transfer.id,
		name: transfer.name,
		stateKind: transfer.stateKind,
		stateLabel: t(transferStateLabelKey(transfer.stateKind)),
		progress: transfer.progress,
		size: transfer.size,
		downloadSpeed: transfer.downloadSpeed,
		uploadSpeed: transfer.uploadSpeed,
		etaSeconds: transfer.etaSeconds,
		addedOn: transfer.addedOn,
		savePath: transfer.savePath,
		titleId,
	};
}

interface SkeletonRow extends Record<string, unknown> {
	id: string;
	index: number;
}

const SKELETON_ROW_COUNT = 10;
/** Compact table body content height for skeleton rows. */
const ROW_CONTENT_HEIGHT = 20;

/** Column widths shared by the live table and its skeleton; name takes the rest. */
const COLUMN_WIDTHS = {
	name: proportional(1),
	state: pixel(132),
	progress: pixel(150),
	size: pixel(108),
	downloadSpeed: pixel(112),
	uploadSpeed: pixel(112),
	eta: pixel(80),
	addedOn: pixel(148),
	savePath: pixel(160),
	actions: pixel(80),
} as const;

/** Starting width of the visible non-name columns plus the 36px selection column. */
function fixedColumnsWidth(visibleColumns: readonly ColumnId[]): number {
	return visibleColumns.reduce((sum, id) => {
		const width = COLUMN_WIDTHS[id];
		return width.type === "pixel" ? sum + width.value : sum;
	}, 36);
}
const NAME_MIN_WIDTH = 240;
/** Room for 1px grid dividers so the default layout never scrolls sideways. */
const CELL_BORDERS_SLACK = 16;

/**
 * Trailing empty column that absorbs leftover space. Every real column has a
 * pixel width, so resizing one column never squeezes its neighbours — the
 * spacer shrinks instead, and the table scrolls once it reaches zero.
 */
const SPACER_COLUMN_KEY = "spacer";
/** Checkbox column injected by the Astryx selection plugin. */
const SELECTION_COLUMN_KEY = "__xds_selection";

/** Fallback minimum when a header has not been measured yet. */
const DEFAULT_HEADER_MIN_WIDTH = 64;

/** Natural width of a header cell's content (sort button or plain label) plus padding. */
function measureHeaderMinWidth(th: HTMLTableCellElement): number {
	const style = getComputedStyle(th);
	const padding =
		Number.parseFloat(style.paddingLeft) +
		Number.parseFloat(style.paddingRight);
	const button = th.querySelector("button");
	let content = 0;
	if (button) {
		// A narrowed column truncates the label: add back whatever is clipped.
		let clipped = 0;
		for (const el of button.querySelectorAll<HTMLElement>("*")) {
			clipped = Math.max(clipped, el.scrollWidth - el.clientWidth);
		}
		content = button.getBoundingClientRect().width + clipped;
	} else {
		const range = document.createRange();
		const walker = document.createTreeWalker(th, NodeFilter.SHOW_TEXT);
		const text = walker.nextNode();
		if (text) {
			range.selectNodeContents(text);
			content = range.getBoundingClientRect().width;
		}
	}
	return content > 0
		? Math.ceil(content + padding) + 2
		: DEFAULT_HEADER_MIN_WIDTH;
}

export const TitleRouterLink = forwardRef<
	HTMLAnchorElement,
	ComponentPropsWithoutRef<"a"> & { href?: string }
>(function TitleRouterLink({ href, ...props }, ref) {
	return <RouterLink ref={ref} to={href ?? "/"} {...props} />;
});

export function titleHref(titleId: string): string {
	return `/title/${encodeURIComponent(titleId)}`;
}

function TransferProgressCell({
	name,
	progress,
}: {
	name: string;
	progress: number;
}) {
	const pct = Math.min(100, Math.max(0, progress * 100));

	return (
		<HStack gap={2} vAlign="center" width="100%" wrap="nowrap">
			<StackItem size="fill">
				<ProgressBar
					isLabelHidden
					label={name}
					value={pct}
					variant={pct >= 100 ? "success" : "accent"}
				/>
			</StackItem>
			<Text
				className="w-12 shrink-0 text-end"
				color="secondary"
				hasTabularNumbers
				type="supporting"
			>
				{formatProgress(progress)}
			</Text>
		</HStack>
	);
}

/** Nothing moving reads as a dash: a column of "0 B/s" hides the live ones. */
function SpeedCell({ speed }: { speed: number }) {
	return (
		<Text
			color={speed > 0 ? "primary" : "secondary"}
			hasTabularNumbers
			type="body"
		>
			{speed > 0 ? formatSpeed(speed) : "—"}
		</Text>
	);
}

/** The glass sheet the table lies on, like the cards of every other page. */
function TableCard({ children }: { children: ReactNode }) {
	return (
		<VStack paddingBlockEnd={3} paddingInline={3} width="100%">
			<Card className="overflow-hidden" padding={0} width="100%">
				{children}
			</Card>
		</VStack>
	);
}

function TransferStatusCell({
	stateKind,
	stateLabel,
}: {
	stateKind: string;
	stateLabel: string;
}) {
	const { variant, isPulsing } = getTransferStatusDot(stateKind);
	return (
		<HStack gap={2} vAlign="center">
			<StatusDot isPulsing={isPulsing} label={stateLabel} variant={variant} />
			<Text hasTruncateTooltip={false} maxLines={1} type="body">
				{stateLabel}
			</Text>
		</HStack>
	);
}

export function TransfersTableSkeleton({
	visibleColumns,
}: {
	visibleColumns: readonly ColumnId[];
}) {
	const { t } = useTranslation("transfers");

	const data = useMemo(
		(): SkeletonRow[] =>
			Array.from({ length: SKELETON_ROW_COUNT }, (_, index) => ({
				id: String(index),
				index,
			})),
		[],
	);

	const columns = useMemo((): TableColumn<SkeletonRow>[] => {
		const cell = (
			index: number,
			offset: number,
			width: number | string,
			options?: {
				radius?: "rounded";
				center?: boolean;
				height?: number;
			},
		) => {
			const skeleton = (
				<Skeleton
					height={options?.height ?? ROW_CONTENT_HEIGHT}
					index={index * 8 + offset}
					radius={options?.radius}
					width={width}
				/>
			);
			return options?.center ? (
				<HStack hAlign="center" width="100%">
					{skeleton}
				</HStack>
			) : (
				skeleton
			);
		};

		const all: TableColumn<SkeletonRow>[] = [
			{
				key: "name",
				header: t("columns.name"),
				width: COLUMN_WIDTHS.name,
				renderCell: ({ index }) => cell(index, 0, "85%"),
			},
			{
				key: "state",
				header: t("columns.state"),
				width: COLUMN_WIDTHS.state,
				renderCell: ({ index }) => cell(index, 1, 88),
			},
			{
				key: "progress",
				header: t("columns.progress"),
				width: COLUMN_WIDTHS.progress,
				renderCell: ({ index }) => cell(index, 2, "90%", { radius: "rounded" }),
			},
			{
				key: "size",
				header: t("columns.size"),
				width: COLUMN_WIDTHS.size,
				align: "end",
				renderCell: ({ index }) => cell(index, 3, 64),
			},
			{
				key: "downloadSpeed",
				header: t("columns.downloadSpeed"),
				width: COLUMN_WIDTHS.downloadSpeed,
				align: "end",
				renderCell: ({ index }) => cell(index, 4, 72),
			},
			{
				key: "uploadSpeed",
				header: t("columns.uploadSpeed"),
				width: COLUMN_WIDTHS.uploadSpeed,
				align: "end",
				renderCell: ({ index }) => cell(index, 5, 72),
			},
			{
				key: "eta",
				header: t("columns.eta"),
				width: COLUMN_WIDTHS.eta,
				align: "end",
				renderCell: ({ index }) => cell(index, 6, 40),
			},
			{
				key: "addedOn",
				header: t("columns.addedOn"),
				width: COLUMN_WIDTHS.addedOn,
				align: "end",
				renderCell: ({ index }) => cell(index, 7, 96),
			},
			{
				key: "savePath",
				header: t("columns.savePath"),
				width: COLUMN_WIDTHS.savePath,
				renderCell: ({ index }) => cell(index, 8, "70%"),
			},
			{
				key: "actions",
				header: t("columns.actions"),
				width: COLUMN_WIDTHS.actions,
				align: "center",
				renderCell: ({ index }) =>
					cell(index, 9, 56, { center: true, radius: "rounded" }),
			},
		];
		return all.filter((column) =>
			visibleColumns.includes(column.key as ColumnId),
		);
	}, [t, visibleColumns]);

	return (
		<TableCard>
			<Table
				columns={columns}
				data={data}
				density="balanced"
				dividers="rows"
				idKey="id"
				textOverflow="truncate"
			/>
		</TableCard>
	);
}

interface DetailedViewProps {
	/** Already narrowed by the page's search and filters. */
	torrents: LiveTransfer[];
	/** Linked title id by torrent hash. */
	titleLinks: Record<string, string> | undefined;
	/** In table order; name and progress are always among them. */
	visibleColumns: readonly ColumnId[];
	onOpen: (hash: string) => void;
	/** While loading or failed: nothing is drawn, sort and widths are kept. */
	isHidden: boolean;
	selectedKeys: Set<string>;
	setSelectedKeys: Dispatch<SetStateAction<Set<string>>>;
	onPauseAction: (action: PauseAction, ids: string[] | "all") => Promise<void>;
	onRequestDelete: (ids: string[]) => void;
	onLinkTitle: (target: LinkTitleTarget) => void;
}

export function DetailedView({
	torrents,
	titleLinks,
	visibleColumns,
	onOpen,
	isHidden,
	selectedKeys,
	setSelectedKeys,
	onPauseAction,
	onRequestDelete,
	onLinkTitle,
}: DetailedViewProps) {
	const navigate = useNavigate();
	const { t } = useTranslation("transfers");
	const { bcp47 } = useLocale();

	const [sortKey, setSortKey] = useState<SortKey>("addedOn");
	const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
	const sortLabels = useMemo(
		(): Record<SortKey, string> => ({
			name: t("columns.name"),
			state: t("columns.state"),
			progress: t("columns.progress"),
			size: t("columns.size"),
			downloadSpeed: t("columns.downloadSpeed"),
			uploadSpeed: t("columns.uploadSpeed"),
			eta: t("columns.eta"),
			addedOn: t("columns.addedOn"),
			savePath: t("columns.savePath"),
		}),
		[t],
	);

	const rows = useMemo(() => {
		const filtered = torrents.map((torrent) =>
			toTransferRow(torrent, t, titleLinks?.[torrent.id] ?? null),
		);

		return filtered.sort((left, right) => {
			let comparison = 0;

			switch (sortKey) {
				case "name":
					comparison = left.name.localeCompare(right.name, bcp47);
					break;
				case "state":
					comparison = left.stateLabel.localeCompare(right.stateLabel, bcp47);
					break;
				case "progress":
					comparison = left.progress - right.progress;
					break;
				case "size":
					comparison = left.size - right.size;
					break;
				case "downloadSpeed":
					comparison = left.downloadSpeed - right.downloadSpeed;
					break;
				case "uploadSpeed":
					comparison = left.uploadSpeed - right.uploadSpeed;
					break;
				case "eta": {
					const leftEta = left.etaSeconds ?? Number.POSITIVE_INFINITY;
					const rightEta = right.etaSeconds ?? Number.POSITIVE_INFINITY;
					comparison = leftEta - rightEta;
					break;
				}
				case "addedOn":
					comparison = left.addedOn - right.addedOn;
					break;
				case "savePath":
					comparison = left.savePath.localeCompare(right.savePath, bcp47);
					break;
			}

			return sortDirection === "asc" ? comparison : -comparison;
		});
	}, [torrents, t, titleLinks, sortKey, sortDirection, bcp47]);

	const { selectionConfig } = useTableSelectionState<TransferRow>({
		data: rows,
		idKey: "id",
		selectedKeys,
		setSelectedKeys,
	});
	const selection = useTableSelection<TransferRow>({
		...selectionConfig,
		getRowLabel: (item) => item.name,
	});
	/** What bulk actions act on: `torrents` is already filtered. */
	const selectedIds = visibleSelection(selectedKeys, torrents);

	const toggleSort = (key: SortKey) => {
		if (sortKey === key) {
			setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
			return;
		}

		setSortKey(key);
		setSortDirection(
			key === "name" || key === "state" || key === "savePath" ? "asc" : "desc",
		);
	};

	const renderSortIcon = (key: SortKey) => {
		if (sortKey !== key) {
			return null;
		}

		return sortDirection === "asc" ? (
			<Icon icon="arrowUp" size="sm" />
		) : (
			<Icon icon="arrowDown" size="sm" />
		);
	};

	const handleTogglePause = (item: TransferRow) =>
		onPauseAction(isTransferPaused(item.stateKind) ? "resume" : "pause", [
			item.id,
		]);

	const requestDeleteSelected = () => {
		if (selectedIds.length > 0) {
			onRequestDelete(selectedIds);
		}
	};

	const openTitle = (titleId: string) =>
		void navigate({ to: "/title/$id", params: { id: titleId } });

	const rowActions = (item: TransferRow): TableContextAction[] => {
		// Right-clicking a row that is part of a multi-selection acts on the selection.
		if (selectedIds.length > 1 && selectedKeys.has(item.id)) {
			const count = selectedIds.length;
			return [
				{
					id: "pause-selected",
					label: t("menu.pauseSelected", { count }),
					icon: <Icon color="warning" icon={Pause} size="sm" />,
					onSelect: () => void onPauseAction("pause", selectedIds),
					group: "transfer",
				},
				{
					id: "resume-selected",
					label: t("menu.resumeSelected", { count }),
					icon: <Icon color="success" icon={Play} size="sm" />,
					onSelect: () => void onPauseAction("resume", selectedIds),
					group: "transfer",
				},
				{
					id: "delete-selected",
					label: t("menu.deleteSelected", { count }),
					icon: <Icon color="error" icon={Trash2} size="sm" />,
					onSelect: requestDeleteSelected,
					group: "danger",
				},
			];
		}

		const paused = isTransferPaused(item.stateKind);
		const titleId = item.titleId;
		return [
			{
				id: "toggle-pause",
				label: paused ? t("resume") : t("pause"),
				icon: paused ? (
					<Icon color="success" icon={Play} size="sm" />
				) : (
					<Icon color="warning" icon={Pause} size="sm" />
				),
				onSelect: () => void handleTogglePause(item),
				group: "transfer",
			},
			...(titleId
				? [
						{
							id: "open-title",
							label: t("menu.openTitle"),
							icon: <Icon icon={Clapperboard} size="sm" />,
							onSelect: () => openTitle(titleId),
							group: "title",
						},
					]
				: []),
			{
				id: "link-title",
				label: titleId ? t("menu.relinkTitle") : t("menu.linkTitle"),
				icon: <Icon icon={Link2} size="sm" />,
				onSelect: () => onLinkTitle({ hash: item.id, name: item.name }),
				group: "title",
			},
			{
				id: "delete",
				label: t("delete"),
				icon: <Icon color="error" icon={Trash2} size="sm" />,
				onSelect: () => onRequestDelete([item.id]),
				group: "danger",
			},
		];
	};

	const rowContextMenu: TablePlugin<TransferRow> = {
		transformBodyCell: (props, column, item) =>
			// The checkbox and spacer cells stay plain: the menu wrapper adds cell
			// padding, which pushes the checkbox off-centre.
			column.key === SELECTION_COLUMN_KEY || column.key === SPACER_COLUMN_KEY
				? props
				: {
						...props,
						contextMenuActions: () => [
							...resolveContextActions(props.contextMenuActions),
							...rowActions(item),
						],
					},
	};

	// A click on the row opens its details; the checkbox and buttons don't.
	const rowClick: TablePlugin<TransferRow> = {
		transformBodyRow: (props, item) => ({
			...props,
			htmlProps: {
				...props.htmlProps,
				onClick: (event) => {
					const target = event.target as Element;
					if (
						// Menus and tooltips are portals: their clicks bubble here too.
						!event.currentTarget.contains(target) ||
						target.closest("a, button, input, label") ||
						window.getSelection()?.toString()
					) {
						return;
					}
					onOpen(item.id);
				},
			},
		}),
		// The padding around the checkbox and the row buttons isn't the row.
		transformBodyCell: (props, column) =>
			column.key === SELECTION_COLUMN_KEY || column.key === "actions"
				? {
						...props,
						htmlProps: {
							...props.htmlProps,
							onClick: (event) => event.stopPropagation(),
						},
					}
				: props,
	};

	const [tableElement, setTableElement] = useState<HTMLTableElement | null>(
		null,
	);
	const [viewportWidth, setViewportWidth] = useState(0);
	const [headerMinWidths, setHeaderMinWidths] = useState<
		Record<string, number>
	>({});
	const [columnWidths, setColumnWidths] = useState<Record<string, number>>({});

	// Track the visible width of the table's scroll container so the name
	// column can fill the screen until the user resizes it.
	useEffect(() => {
		const viewport = tableElement?.parentElement;
		if (!viewport) {
			return;
		}
		const observer = new ResizeObserver(([entry]) => {
			if (entry) {
				setViewportWidth(entry.contentRect.width);
			}
		});
		observer.observe(viewport);
		return () => observer.disconnect();
	}, [tableElement]);

	// A column can't be resized narrower than its header button.
	// Header text changes with the locale (t), the set of headers with the picker.
	useLayoutEffect(() => {
		if (!tableElement) {
			return;
		}
		const mins: Record<string, number> = {};
		for (const th of tableElement.querySelectorAll<HTMLTableCellElement>(
			"th[data-column-key]",
		)) {
			const key = th.getAttribute("data-column-key");
			if (key && key !== SPACER_COLUMN_KEY && key !== SELECTION_COLUMN_KEY) {
				mins[key] = measureHeaderMinWidth(th);
			}
		}
		setHeaderMinWidths(mins);
	}, [tableElement, t, visibleColumns]);

	const nameWidth = Math.max(
		NAME_MIN_WIDTH,
		headerMinWidths.name ?? 0,
		Math.floor(
			viewportWidth - fixedColumnsWidth(visibleColumns) - CELL_BORDERS_SLACK,
		),
	);

	// Not memoised: the cells call handlers the page recreates on every render.
	const buildColumns = (): TableColumn<TransferRow>[] => {
		const sortableHeader = (key: SortKey) => (
			<Button
				// The label lines up with the values, not the button's edge.
				className="-mx-3"
				endContent={renderSortIcon(key)}
				label={sortLabels[key]}
				onClick={() => toggleSort(key)}
				size="sm"
				variant="ghost"
			/>
		);

		const all: TableColumn<TransferRow>[] = [
			{
				key: "name",
				header: sortableHeader("name"),
				width: pixel(nameWidth),
				renderCell: (item) => {
					const nameTooltip = (
						<Text
							as="div"
							className="max-w-sm whitespace-normal break-all text-surface"
							color="inherit"
							type="inherit"
						>
							{item.name}
						</Text>
					);
					return (
						<Tooltip content={nameTooltip} placement="above">
							{item.titleId ? (
								<Link
									as={TitleRouterLink}
									href={titleHref(item.titleId)}
									maxLines={1}
									type="body"
								>
									{item.name}
								</Link>
							) : (
								<Text hasTruncateTooltip={false} maxLines={1} type="body">
									{item.name}
								</Text>
							)}
						</Tooltip>
					);
				},
			},
			{
				key: "state",
				header: sortableHeader("state"),
				width: COLUMN_WIDTHS.state,
				renderCell: (item) => (
					<TransferStatusCell
						stateKind={item.stateKind}
						stateLabel={item.stateLabel}
					/>
				),
			},
			{
				key: "progress",
				header: sortableHeader("progress"),
				width: COLUMN_WIDTHS.progress,
				renderCell: (item) => (
					<TransferProgressCell name={item.name} progress={item.progress} />
				),
			},
			{
				key: "size",
				header: sortableHeader("size"),
				width: COLUMN_WIDTHS.size,
				align: "end",
				renderCell: (item) => (
					<Text hasTabularNumbers type="body">
						{formatBytes(item.size)}
					</Text>
				),
			},
			{
				key: "downloadSpeed",
				header: sortableHeader("downloadSpeed"),
				width: COLUMN_WIDTHS.downloadSpeed,
				align: "end",
				renderCell: (item) => <SpeedCell speed={item.downloadSpeed} />,
			},
			{
				key: "uploadSpeed",
				header: sortableHeader("uploadSpeed"),
				width: COLUMN_WIDTHS.uploadSpeed,
				align: "end",
				renderCell: (item) => <SpeedCell speed={item.uploadSpeed} />,
			},
			{
				key: "eta",
				header: sortableHeader("eta"),
				width: COLUMN_WIDTHS.eta,
				align: "end",
				renderCell: (item) => (
					<Text hasTabularNumbers type="body">
						{formatEta(item.etaSeconds, bcp47)}
					</Text>
				),
			},
			{
				key: "addedOn",
				header: sortableHeader("addedOn"),
				width: COLUMN_WIDTHS.addedOn,
				align: "end",
				renderCell: (item) => (
					<Text hasTabularNumbers type="body">
						{formatAddedOn(item.addedOn, bcp47)}
					</Text>
				),
			},
			{
				key: "savePath",
				header: sortableHeader("savePath"),
				width: COLUMN_WIDTHS.savePath,
			},
			{
				key: "actions",
				header: t("columns.actions"),
				width: COLUMN_WIDTHS.actions,
				align: "center",
				renderCell: (item) => {
					const paused = isTransferPaused(item.stateKind);
					const actionLabel = paused ? t("resume") : t("pause");
					return (
						<HStack gap={1} hAlign="center" width="100%">
							<IconButton
								clickAction={() => handleTogglePause(item)}
								icon={
									paused ? (
										<Icon color="success" icon={Play} size="sm" />
									) : (
										<Icon color="warning" icon={Pause} size="sm" />
									)
								}
								label={actionLabel}
								size="sm"
								tooltip={actionLabel}
								variant="ghost"
							/>
							<IconButton
								icon={<Icon color="error" icon={Trash2} size="sm" />}
								label={t("delete")}
								onClick={() => onRequestDelete([item.id])}
								size="sm"
								tooltip={t("deleteTooltip")}
								variant="ghost"
							/>
						</HStack>
					);
				},
			},
			{
				key: SPACER_COLUMN_KEY,
				header: null,
				width: proportional(1, { minWidth: 0 }),
				renderCell: () => null,
			},
		];
		return all.filter(
			(column) =>
				column.key === SPACER_COLUMN_KEY ||
				visibleColumns.includes(column.key as ColumnId),
		);
	};
	const columns = buildColumns();

	// The resize plugin reads per-column minimums from the declared pixel
	// widths of the columns it is given, so hand it the measured header widths.
	const resizeColumns = columns.map((column) =>
		column.key === SPACER_COLUMN_KEY
			? column
			: {
					...column,
					width: pixel(headerMinWidths[column.key] ?? DEFAULT_HEADER_MIN_WIDTH),
				},
	);

	const columnResize = useTableColumnResize<TransferRow>({
		columnWidths,
		// The config is typed for untyped rows; it only reads keys and widths.
		columns: resizeColumns as unknown as TableColumn<Record<string, unknown>>[],
		onColumnResizeEnd: (updates) => {
			setColumnWidths((prev) => ({ ...prev, ...updates }));
		},
	});

	if (isHidden || rows.length === 0) {
		return null;
	}

	return (
		<TableCard>
			<Table
				columns={columns}
				data={rows}
				density="balanced"
				dividers="rows"
				hasHover
				idKey="id"
				plugins={{ selection, columnResize, rowContextMenu, rowClick }}
				ref={setTableElement}
				textOverflow="truncate"
			/>
		</TableCard>
	);
}
