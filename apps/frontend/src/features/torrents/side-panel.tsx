"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { Banner } from "@astryxdesign/core/Banner";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import {
	MetadataList,
	MetadataListItem,
} from "@astryxdesign/core/MetadataList";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import {
	pixel,
	proportional,
	Table,
	type TableColumn,
} from "@astryxdesign/core/Table";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatAddedOn, formatBytes } from "#/shared/lib/format";
import { isTransferPaused } from "#/shared/lib/transfer-status";
import { queryClient, trpc } from "#/shared/lib/trpc";
import type { LiveTransfer } from "#/shared/lib/trpc-subscription";

import { type PauseAction, titleHref, TitleRouterLink } from "./detailed-view";
import { FileTreeView } from "./file-tree-view";
import {
	canApplySelection,
	formatRatio,
	initialSelection,
	maskTrackerUrl,
	reconcileSelection,
} from "./panel-state";

const WIDTH = 640;
const PEERS_POLL_MS = 3000;
/** The list changes every second or so; the details are asked for less often. */
const DETAIL_THROTTLE_MS = 2000;

type PanelTab = "files" | "peers" | "trackers" | "general";
const TABS: readonly PanelTab[] = ["files", "peers", "trackers", "general"];

type Props = {
	/** The torrent to show; null closes the panel. */
	hash: string | null;
	/** Its row in the live list, once there is one. */
	transfer: LiveTransfer | undefined;
	/** The Title it is linked to; `name` is absent until the card loads. */
	title: { id: string; name: string | undefined } | undefined;
	onClose: () => void;
	onPauseAction: (action: PauseAction, ids: string[]) => Promise<void>;
	onRequestDelete: (ids: string[]) => void;
	onPlay: (hash: string, fileIdx: number, name: string) => void;
};

export function SidePanel({ hash, onClose, ...props }: Props) {
	const { t } = useTranslation("transfers");
	const { isMobile } = useAppShellMobile();
	const shared = {
		isOpen: hash !== null,
		label: props.transfer?.name ?? t("panel.label"),
		onOpenChange: (open: boolean) => {
			if (!open) onClose();
		},
	};
	const body =
		hash !== null ? (
			<PanelBody hash={hash} key={hash} onClose={onClose} {...props} />
		) : null;

	return isMobile ? (
		<BottomSheet height="tall" {...shared}>
			{body}
		</BottomSheet>
	) : (
		<Drawer width={WIDTH} {...shared}>
			{body}
		</Drawer>
	);
}

function useDetail(hash: string, transfer: LiveTransfer | undefined) {
	const detail = useQuery(trpc.engine.detail.queryOptions({ id: hash }));
	const { refetch } = detail;
	const signature = transfer
		? `${transfer.progress}:${transfer.stateKind}`
		: null;
	const seenRef = useRef(signature);
	const refetchedAtRef = useRef(0);

	// A change within the throttle window is picked up when the window ends.
	useEffect(() => {
		if (signature === seenRef.current) return;
		const wait = refetchedAtRef.current + DETAIL_THROTTLE_MS - Date.now();
		const timer = setTimeout(
			() => {
				seenRef.current = signature;
				refetchedAtRef.current = Date.now();
				void refetch();
			},
			Math.max(0, wait),
		);
		return () => clearTimeout(timer);
	}, [signature, refetch]);

	return detail;
}

type Detail = NonNullable<ReturnType<typeof useDetail>["data"]>;

function LoadError({ error }: { error: { message: string } }) {
	const { t } = useTranslation(["transfers", "common"]);
	return (
		<Banner
			status="error"
			title={
				error.message === "engine_unavailable"
					? t("common:engine.unavailableTitle")
					: t("panel.loadFailed")
			}
		/>
	);
}

function PanelBody({
	hash,
	transfer,
	title,
	onClose,
	onPauseAction,
	onRequestDelete,
	onPlay,
}: Omit<Props, "hash"> & { hash: string }) {
	const { t } = useTranslation("transfers");
	const { isMobile } = useAppShellMobile();
	const [tab, setTab] = useState<PanelTab>("files");
	const detail = useDetail(hash, transfer);
	const data = detail.data;
	const name = transfer?.name ?? data?.name ?? hash;
	const savePath = data?.savePath ?? transfer?.savePath;
	const actions = (
		<TorrentActions
			hash={hash}
			onPauseAction={onPauseAction}
			onRequestDelete={onRequestDelete}
			transfer={transfer}
		/>
	);

	return (
		<Layout
			content={
				<LayoutContent>
					<VStack gap={3} width="100%">
						<TabList
							hasDivider
							onChange={(value) => setTab(value as PanelTab)}
							value={tab}
						>
							{TABS.map((item) => (
								<Tab key={item} label={t(`panel.tabs.${item}`)} value={item} />
							))}
						</TabList>
						{detail.error && !data ? <LoadError error={detail.error} /> : null}
						{detail.isPending ? <Spinner /> : null}
						{data === null ? <EmptyState title={t("panel.notFound")} /> : null}
						{data ? (
							<>
								{/* Kept mounted so staged file edits survive a tab switch. */}
								<FilesTab
									detail={data}
									isHidden={tab !== "files"}
									onPlay={(fileIdx, fileName) =>
										onPlay(hash, fileIdx, fileName)
									}
								/>
								{tab === "peers" ? <PeersTab hash={hash} /> : null}
								{tab === "trackers" ? <TrackersTab hash={hash} /> : null}
								{tab === "general" ? (
									<GeneralTab
										// A phone keeps them in the footer, on every tab.
										actions={isMobile ? null : actions}
										detail={data}
									/>
								) : null}
							</>
						) : null}
					</VStack>
				</LayoutContent>
			}
			footer={
				isMobile ? (
					<LayoutFooter hasDivider>
						<HStack gap={2} hAlign="between" width="100%">
							{actions}
						</HStack>
					</LayoutFooter>
				) : undefined
			}
			header={
				<DrawerHeader
					onOpenChange={onClose}
					subtitle={
						<>
							{title ? (
								<Text display="block" type="inherit">
									<Link as={TitleRouterLink} href={titleHref(title.id)}>
										{title.name ?? t("menu.openTitle")}
									</Link>
								</Text>
							) : null}
							{savePath ? (
								<Text display="block" type="inherit" wordBreak="break-all">
									{savePath}
								</Text>
							) : null}
						</>
					}
					title={
						<Text
							maxLines={isMobile ? 3 : 0}
							type={isMobile ? "body" : "inherit"}
							weight={isMobile ? "semibold" : undefined}
							wordBreak="break-all"
						>
							{name}
						</Text>
					}
				/>
			}
		/>
	);
}

function FilesTab({
	detail,
	isHidden,
	onPlay,
}: {
	detail: Detail;
	isHidden: boolean;
	onPlay: (fileIdx: number, name: string) => void;
}) {
	const { t } = useTranslation("transfers");
	const toast = useToast();
	const included = detail.files
		.filter((file) => file.included)
		.map((file) => file.index);
	const [staged, setStaged] = useState(() => initialSelection(included));
	// Adjusted while rendering, so a stale selection is never drawn.
	const current = reconcileSelection(staged, included);
	if (current !== staged) setStaged(current);

	const setFiles = useMutation(trpc.engine.setFiles.mutationOptions());

	const apply = async () => {
		try {
			await setFiles.mutateAsync({
				id: detail.id,
				onlyFiles: [...current.selected],
			});
			await queryClient.invalidateQueries({
				queryKey: trpc.engine.detail.queryKey({ id: detail.id }),
			});
		} catch {
			toast({ type: "error", body: t("panel.applyFailed") });
		}
	};

	if (isHidden) return null;

	return (
		<VStack gap={3} width="100%">
			<FileTreeView
				files={detail.files}
				mode="runtime"
				onChange={(selected) => setStaged({ ...current, selected })}
				onPlay={(index) => {
					const file = detail.files.find((item) => item.index === index);
					onPlay(index, file?.path.at(-1) ?? detail.name);
				}}
				selected={current.selected}
			/>
			<HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
				<Text type="supporting">{t("panel.filesHint")}</Text>
				<Button
					clickAction={apply}
					isDisabled={!canApplySelection(current)}
					label={t("panel.apply")}
					variant="primary"
				/>
			</HStack>
		</VStack>
	);
}

function TorrentActions({
	hash,
	transfer,
	onPauseAction,
	onRequestDelete,
}: Pick<Props, "transfer" | "onPauseAction" | "onRequestDelete"> & {
	hash: string;
}) {
	const { t } = useTranslation("transfers");
	const paused = transfer ? isTransferPaused(transfer.stateKind) : false;

	return (
		<>
			{transfer ? (
				<Button
					clickAction={() => onPauseAction(paused ? "resume" : "pause", [hash])}
					label={paused ? t("resume") : t("pause")}
				/>
			) : null}
			<Button
				label={t("panel.delete")}
				onClick={() => onRequestDelete([hash])}
				variant="destructive"
			/>
		</>
	);
}

type PeerRow = {
	address: string;
	client: string | null;
	connKind: string | null;
	downloadedBytes: number;
	uploadedBytes: number;
};

function PeersTab({ hash }: { hash: string }) {
	const { t } = useTranslation("transfers");
	const { isMobile } = useAppShellMobile();
	// Mounted only while the tab is open, which is what stops the polling.
	const peers = useQuery({
		...trpc.engine.peers.queryOptions({ id: hash }),
		refetchInterval: PEERS_POLL_MS,
	});

	if (peers.error && !peers.data) return <LoadError error={peers.error} />;
	if (!peers.data) return <Spinner />;
	if (peers.data.length === 0) {
		return <EmptyState title={t("panel.noPeers")} />;
	}

	if (isMobile) {
		return (
			<List density="compact" hasDividers>
				{peers.data.map((peer) => (
					<ListItem
						description={[peer.client, peer.connKind]
							.filter(Boolean)
							.join(" · ")}
						endContent={
							<Text hasTabularNumbers type="supporting">
								{`↓ ${formatBytes(peer.downloadedBytes)} · ↑ ${formatBytes(peer.uploadedBytes)}`}
							</Text>
						}
						key={peer.address}
						label={peer.address}
					/>
				))}
			</List>
		);
	}

	const bytes = (value: number) => (
		<Text hasTabularNumbers type="body">
			{formatBytes(value)}
		</Text>
	);
	const columns: TableColumn<PeerRow>[] = [
		{
			key: "address",
			header: t("panel.peers.address"),
			width: proportional(2),
		},
		{
			key: "client",
			header: t("panel.peers.client"),
			width: proportional(1),
			renderCell: (peer) => peer.client ?? "—",
		},
		{
			key: "connKind",
			header: t("panel.peers.connKind"),
			width: pixel(96),
			renderCell: (peer) => peer.connKind ?? "—",
		},
		{
			key: "downloadedBytes",
			header: t("panel.peers.downloaded"),
			width: pixel(96),
			align: "end",
			renderCell: (peer) => bytes(peer.downloadedBytes),
		},
		{
			key: "uploadedBytes",
			header: t("panel.peers.uploaded"),
			width: pixel(96),
			align: "end",
			renderCell: (peer) => bytes(peer.uploadedBytes),
		},
	];

	return (
		<Table
			columns={columns}
			data={peers.data}
			density="compact"
			idKey="address"
			textOverflow="truncate"
		/>
	);
}

function TrackersTab({ hash }: { hash: string }) {
	const { t } = useTranslation("transfers");
	const trackers = useQuery(trpc.engine.trackers.queryOptions({ id: hash }));

	if (trackers.error && !trackers.data) {
		return <LoadError error={trackers.error} />;
	}
	if (!trackers.data) return <Spinner />;
	if (trackers.data.length === 0) {
		return <EmptyState title={t("panel.noTrackers")} />;
	}

	return (
		<List density="compact" hasDividers>
			{trackers.data.map((url) => (
				<ListItem
					key={url}
					label={
						<Text type="body" wordBreak="break-all">
							{maskTrackerUrl(url)}
						</Text>
					}
				/>
			))}
		</List>
	);
}

function GeneralTab({
	detail,
	actions,
}: {
	detail: Detail;
	/** Pause and delete, shown next to the playlist button. */
	actions: ReactNode;
}) {
	const { t } = useTranslation("transfers");
	const { bcp47 } = useLocale();
	const toast = useToast();

	const copyHash = async () => {
		try {
			await navigator.clipboard.writeText(detail.id);
			toast({ body: t("panel.hashCopied") });
		} catch {
			toast({ type: "error", body: t("panel.hashCopyFailed") });
		}
	};

	/** Signed links expire, so one is made for every click. */
	const downloadPlaylist = async () => {
		try {
			const { url } = await queryClient.fetchQuery({
				...trpc.engine.playlistLink.queryOptions({ id: detail.id }),
				staleTime: 0,
				gcTime: 0,
			});
			// Served as an attachment, so this downloads without leaving the page.
			window.location.assign(url);
		} catch {
			toast({ type: "error", body: t("player.linkFailed") });
		}
	};

	return (
		<VStack gap={4} width="100%">
			<MetadataList>
				<MetadataListItem label={t("panel.info.hash")}>
					<HStack gap={1} vAlign="center">
						<Text type="code" wordBreak="break-all">
							{detail.id}
						</Text>
						<IconButton
							icon={<Copy />}
							label={t("panel.copyHash")}
							onClick={() => void copyHash()}
							size="sm"
							tooltip={t("panel.copyHash")}
							variant="ghost"
						/>
					</HStack>
				</MetadataListItem>
				<MetadataListItem label={t("panel.info.path")}>
					<Text type="body" wordBreak="break-all">
						{detail.savePath}
					</Text>
				</MetadataListItem>
				<MetadataListItem label={t("panel.info.added")}>
					{formatAddedOn(
						detail.addedAt ? Date.parse(detail.addedAt) / 1000 : 0,
						bcp47,
					)}
				</MetadataListItem>
				<MetadataListItem label={t("panel.info.size")}>
					{formatBytes(detail.totalBytes)}
				</MetadataListItem>
				<MetadataListItem label={t("panel.info.ratio")}>
					{formatRatio(detail.uploadedBytes, detail.totalBytes)}
				</MetadataListItem>
				{detail.topicUrl ? (
					<MetadataListItem label={t("panel.info.source")}>
						<Link href={detail.topicUrl} isExternalLink>
							{t("panel.openTopic")}
						</Link>
					</MetadataListItem>
				) : null}
			</MetadataList>
			<HStack gap={2} wrap="wrap">
				<Button clickAction={downloadPlaylist} label={t("panel.playlist")} />
				{actions}
			</HStack>
		</VStack>
	);
}
