"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { DialogHeader } from "@astryxdesign/core/Dialog";
import { FileInput } from "@astryxdesign/core/FileInput";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useToast } from "@astryxdesign/core/Toast";
import type { TFunction } from "i18next";
import { ArrowLeft, Pause, Play } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { formatBytes } from "#/shared/lib/format";
import { queryClient, trpc, trpcClient } from "#/shared/lib/trpc";
import { AdaptiveDialog } from "#/shared/ui/adaptive-dialog";

import { magnetFromPaste } from "./add-entry";
import { AddTorrentPreview } from "./add-torrent-preview";
import { selectedBytes } from "./file-tree";
import {
	type AddItem,
	createAddItem,
	MAX_TORRENT_FILE_BYTES,
	type ResolvedAddItem,
	toWireSource,
	useAddItems,
	useFreeSpace,
} from "./use-add-items";

export type AddTorrentInitial = { files?: File[]; magnet?: string };

type Props = {
	open: boolean;
	/** Read when the dialog opens; null starts at the source step. */
	initial: AddTorrentInitial | null;
	onOpenChange: (open: boolean) => void;
};

/** Elements that act on Enter themselves. */
const OWN_ENTER =
	'button, a, textarea, input:not([type="checkbox"]), [role="combobox"], [role="listbox"], [role="option"], [role="treeitem"]';

export function AddTorrentDialog({ open, initial, onOpenChange }: Props) {
	const { t } = useTranslation("transfers");
	const submitRef = useRef<(() => void) | null>(null);

	const handleKeyDown = (event: KeyboardEvent) => {
		const { target } = event;
		if (
			event.key !== "Enter" ||
			event.defaultPrevented ||
			event.repeat ||
			(target instanceof Element && target.closest(OWN_ENTER))
		) {
			return;
		}
		event.preventDefault();
		submitRef.current?.();
	};

	return (
		<AdaptiveDialog
			label={t("addDialog.title")}
			sheetHeight="tall"
			isOpen={open}
			maxHeight="85dvh"
			onKeyDown={handleKeyDown}
			onOpenChange={onOpenChange}
			purpose="form"
			width={720}
		>
			{open ? (
				<AddTorrentFlow
					initial={initial}
					onOpenChange={onOpenChange}
					submitRef={submitRef}
				/>
			) : null}
		</AdaptiveDialog>
	);
}

function initialItems(initial: AddTorrentInitial | null): AddItem[] {
	if (initial?.magnet) {
		return [createAddItem({ kind: "magnet", uri: initial.magnet })];
	}
	return (initial?.files ?? []).map((file) =>
		createAddItem({ kind: "file", file }),
	);
}

function previewErrorText(error: Error, t: TFunction) {
	if (error.message === "preview_timeout") {
		return { title: t("transfers:addDialog.previewTimeout") };
	}
	if (error.message === "engine_unavailable") {
		return {
			title: t("common:engine.unavailableTitle"),
			description: t("common:engine.unavailableDescription"),
		};
	}
	return {
		title: t("transfers:addDialog.previewFailed"),
		description: error.message.includes("torrent_file_too_large")
			? t("transfers:addDialog.fileTooLarge")
			: error.message,
	};
}

function canAdd(entry: ResolvedAddItem) {
	return Boolean(
		!entry.item.added &&
		entry.preview &&
		!entry.preview.alreadyAdded &&
		entry.preset &&
		entry.selected.size > 0,
	);
}

function AddTorrentFlow({
	initial,
	onOpenChange,
	submitRef,
}: {
	initial: AddTorrentInitial | null;
	onOpenChange: (open: boolean) => void;
	submitRef: { current: (() => void) | null };
}) {
	const { t } = useTranslation(["transfers", "common"]);
	const { isMobile } = useAppShellMobile();
	const toast = useToast();

	const [items, setItems] = useState(() => initialItems(initial));
	const [activeKey, setActiveKey] = useState<string | null>(null);
	const [magnet, setMagnet] = useState(initial?.magnet ?? "");
	const [isMagnetInvalid, setIsMagnetInvalid] = useState(false);
	const [failures, setFailures] = useState<{ key: string; text: string }[]>([]);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const magnetRef = useRef<HTMLInputElement>(null);
	const previewRef = useRef<HTMLDivElement>(null);
	const isSubmittingRef = useRef(false);
	const isMountedRef = useRef(true);

	const { resolved, presets, presetsError } = useAddItems(items);
	const freeSpace = useFreeSpace();

	const ready = resolved.filter((entry) => entry.preview);
	const active =
		resolved.find((entry) => entry.item.key === activeKey) ??
		ready[0] ??
		resolved[0];
	const isPreviewStep = ready.length > 0;
	const isResolving = resolved.some((entry) => entry.isPreviewLoading);
	const canSubmit =
		!isSubmitting &&
		!isResolving &&
		!resolved.some((entry) => entry.isTitleLoading) &&
		resolved.some(canAdd);

	useEffect(() => {
		isMountedRef.current = true;
		return () => {
			isMountedRef.current = false;
		};
	}, []);

	// The source inputs unmount with focus; keep it inside the dialog so Enter works.
	useEffect(() => {
		if (isPreviewStep) previewRef.current?.focus();
	}, [isPreviewStep]);

	const start = (next: AddItem[]) => {
		setItems(next);
		setActiveKey(null);
		setFailures([]);
	};

	const updateItem = (key: string, patch: Partial<AddItem>) => {
		setItems((current) =>
			current.map((item) => (item.key === key ? { ...item, ...patch } : item)),
		);
	};

	const handleNext = () => {
		const value = magnet.trim();
		const uri = value.startsWith("magnet:")
			? value
			: magnetFromPaste(null, value);
		setIsMagnetInvalid(!uri);
		if (uri) {
			start([createAddItem({ kind: "magnet", uri })]);
		}
	};

	const handlePaste = async () => {
		try {
			setMagnet((await navigator.clipboard.readText()).trim());
			setIsMagnetInvalid(false);
		} catch {
			magnetRef.current?.focus();
		}
	};

	const handleApplyAll = () => {
		if (!active) return;
		const { item, preset, subfolder } = active;
		setItems((current) =>
			current.map((other) =>
				other.key === item.key
					? other
					: {
							...other,
							presetId: preset?.id,
							// "No subfolder" carries over; otherwise each renders its own.
							subfolder: subfolder.trim() === "" ? "" : undefined,
							selection:
								"mode" in item.selection ? item.selection : other.selection,
						},
			),
		);
	};

	/** Adds one torrent; returns why it could not be added, or null. */
	const addOne = async (
		entry: ResolvedAddItem,
		paused: boolean,
	): Promise<string | null> => {
		const { item, preview, preset, selected, title } = entry;
		if (!preview) {
			return entry.error
				? previewErrorText(entry.error, t).title
				: t("addDialog.addFailed");
		}
		if (preview.alreadyAdded) return t("addDialog.alreadyAdded");
		if (!preset) return t("addDialog.addFailed");
		if (selected.size === 0) return t("addDialog.noFiles");

		let infoHash: string;
		try {
			({ infoHash } = await trpcClient.engine.addManual.mutate({
				source: await toWireSource(item.source),
				presetId: preset.id,
				subfolder: entry.subfolder.trim(),
				onlyFiles:
					selected.size === preview.files.length ? null : [...selected],
				paused,
			}));
		} catch (err) {
			const message = err instanceof Error ? err.message : "";
			if (message === "already_added") return t("addDialog.alreadyAdded");
			if (message === "add_timeout") return t("addDialog.addTimeout");
			if (message === "engine_unavailable") {
				return t("common:engine.unavailableTitle");
			}
			return message || t("addDialog.addFailed");
		}

		updateItem(item.key, { added: true });
		if (title) {
			try {
				await trpcClient.title.linkTransfer.mutate({
					hash: infoHash,
					titleId: title.titleId,
				});
				if (item.watch) {
					await trpcClient.title.setWatch.mutate({
						id: title.titleId,
						watch: "tracking",
					});
				}
			} catch {
				toast({ type: "error", body: t("addDialog.linkFailed") });
			}
		}
		return null;
	};

	const submit = async (paused: boolean) => {
		if (!canSubmit || isSubmittingRef.current) return;
		isSubmittingRef.current = true;
		setIsSubmitting(true);
		setFailures([]);

		const failed: { key: string; text: string }[] = [];
		let addedCount = 0;
		for (const entry of resolved) {
			if (entry.item.added) continue;
			const reason = await addOne(entry, paused);
			if (reason === null) addedCount += 1;
			else {
				failed.push({ key: entry.item.key, text: `${entry.name}: ${reason}` });
			}
		}

		if (addedCount > 0) {
			toast({ body: t("addDialog.added") });
			void queryClient.invalidateQueries({
				queryKey: trpc.title.transferLinks.queryKey(),
			});
			void queryClient.invalidateQueries({
				queryKey: trpc.title.transferCards.queryKey(),
			});
		}
		isSubmittingRef.current = false;
		if (!isMountedRef.current) return;
		setIsSubmitting(false);
		if (failed.length > 0) setFailures(failed);
		else onOpenChange(false);
	};

	// The dialog element owns the Enter handler; hand it this render's submit.
	useEffect(() => {
		submitRef.current = isPreviewStep ? () => void submit(false) : null;
	});

	const sourceErrors = resolved.filter((entry) => entry.error);
	const sourceStep = (
		<VStack gap={3} width="100%">
			{sourceErrors.map((entry) => (
				<Banner
					key={entry.item.key}
					status="error"
					{...previewErrorText(entry.error as Error, t)}
				/>
			))}
			<FileInput
				accept=".torrent"
				isLabelHidden
				isMultiple
				label={t("addDialog.dropLabel")}
				maxSize={MAX_TORRENT_FILE_BYTES}
				mode="dropzone"
				onChange={(value) => {
					const files = value ? [value].flat() : [];
					if (files.length > 0) {
						start(files.map((file) => createAddItem({ kind: "file", file })));
					}
				}}
				placeholder={t("addDialog.chooseFile")}
				value={null}
				width="100%"
			/>
			<Text color="secondary" justify="center">
				{t("addDialog.or")}
			</Text>
			<HStack gap={2} vAlign="start">
				<StackItem size="fill">
					<TextInput
						isLabelHidden
						label={t("addDialog.magnetLabel")}
						onChange={(value) => {
							setMagnet(value);
							setIsMagnetInvalid(false);
						}}
						onEnter={handleNext}
						placeholder={t("addDialog.magnetPlaceholder")}
						ref={magnetRef}
						status={
							isMagnetInvalid
								? { type: "error", message: t("addDialog.magnetInvalid") }
								: undefined
						}
						value={magnet}
						width="100%"
					/>
				</StackItem>
				<Button
					label={t("addDialog.paste")}
					onClick={() => void handlePaste()}
				/>
			</HStack>
			{isResolving ? <Spinner label={t("addDialog.resolving")} /> : null}
		</VStack>
	);

	const activeContent = active?.preview ? (
		<AddTorrentPreview
			entry={{ ...active, preview: active.preview }}
			key={active.item.key}
			onChange={(patch) => updateItem(active.item.key, patch)}
			onSubmit={() => void submit(false)}
			presets={presets}
		/>
	) : active?.error ? (
		<Banner status="error" {...previewErrorText(active.error, t)} />
	) : (
		<Spinner label={t("addDialog.resolving")} />
	);

	const previewStep = (
		<VStack
			className="outline-none"
			gap={3}
			ref={previewRef}
			tabIndex={-1}
			width="100%"
		>
			{failures.length > 0 ? (
				<Banner
					collapsible={false}
					status="error"
					title={t("addDialog.failedTitle")}
				>
					<VStack gap={1}>
						{failures.map((failure) => (
							<Text key={failure.key} type="supporting" wordBreak="break-word">
								{failure.text}
							</Text>
						))}
					</VStack>
				</Banner>
			) : null}
			{presetsError ? (
				<Banner status="error" title={presetsError.message} />
			) : null}
			{resolved.length > 1 ? (
				<HStack gap={3} vAlign="start" wrap="wrap">
					<VStack className="w-full sm:w-52" gap={2}>
						<Button
							isDisabled={!active?.preview}
							label={t("addDialog.applyAll")}
							onClick={handleApplyAll}
							size="sm"
						/>
						<List
							density="compact"
							hasDividers
							header={t("addDialog.itemsLabel")}
						>
							{resolved.map((entry) => (
								<ListItem
									description={
										entry.item.added
											? t("addDialog.itemAdded")
											: entry.preview?.alreadyAdded
												? t("addDialog.alreadyAdded")
												: entry.error
													? previewErrorText(entry.error, t).title
													: entry.isPreviewLoading
														? t("addDialog.resolving")
														: formatBytes(entry.preview?.totalBytes ?? 0)
									}
									isSelected={entry === active}
									key={entry.item.key}
									label={entry.name}
									onClick={() => setActiveKey(entry.item.key)}
								/>
							))}
						</List>
					</VStack>
					<StackItem className="min-w-0" size="fill">
						{activeContent}
					</StackItem>
				</HStack>
			) : (
				activeContent
			)}
		</VStack>
	);

	const selectedSize = active?.preview
		? selectedBytes(active.preview.files, active.selected)
		: 0;
	const presetFree = freeSpace.find(
		(space) => space.presetId === active?.preset?.id,
	)?.freeBytes;
	const freeAfter = presetFree == null ? null : presetFree - selectedSize;

	return (
		<Layout
			content={
				<LayoutContent>
					{isPreviewStep ? previewStep : sourceStep}
				</LayoutContent>
			}
			footer={
				<LayoutFooter hasDivider>
					{isPreviewStep ? (
						<HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
							<HStack
								className={
									freeAfter !== null && freeAfter < 0 ? "text-red-vivid" : ""
								}
							>
								<Text color="inherit" hasTabularNumbers type="supporting">
									{freeAfter === null
										? t("addDialog.selected", {
												size: formatBytes(selectedSize),
											})
										: t("addDialog.selectedFree", {
												size: formatBytes(selectedSize),
												free: `${freeAfter < 0 ? "−" : ""}${formatBytes(Math.abs(freeAfter))}`,
											})}
								</Text>
							</HStack>
							<HStack
								gap={2}
								width={isMobile ? "100%" : undefined}
								wrap={isMobile ? "nowrap" : "wrap"}
							>
								<Button
									icon={<Icon icon={ArrowLeft} size="sm" />}
									isDisabled={isSubmitting}
									isIconOnly={isMobile}
									label={t("addDialog.back")}
									onClick={() => start([])}
									variant="ghost"
								/>
								{/* A sheet is closed by its cross or a swipe down. */}
								{isMobile ? null : (
									<Button
										label={t("addDialog.cancel")}
										onClick={() => onOpenChange(false)}
										variant="ghost"
									/>
								)}
								<Button
									icon={<Icon icon={Pause} size="sm" />}
									isDisabled={!canSubmit}
									label={
										isMobile
											? t("addDialog.addPausedShort")
											: t("addDialog.addPaused")
									}
									onClick={() => void submit(true)}
								/>
								<StackItem size={isMobile ? "fill" : undefined}>
									<Button
										icon={<Icon color="inherit" icon={Play} size="sm" />}
										isDisabled={!canSubmit}
										isLoading={isSubmitting}
										label={t("addDialog.download")}
										onClick={() => void submit(false)}
										variant="primary"
										width={isMobile ? "100%" : undefined}
									/>
								</StackItem>
							</HStack>
						</HStack>
					) : (
						<HStack gap={2} hAlign="end">
							<Button
								label={t("addDialog.cancel")}
								onClick={() => onOpenChange(false)}
								variant="ghost"
							/>
							<Button
								isDisabled={!magnet.trim() || isResolving}
								label={t("addDialog.next")}
								onClick={handleNext}
								variant="primary"
							/>
						</HStack>
					)}
				</LayoutFooter>
			}
			header={
				<DialogHeader
					onOpenChange={onOpenChange}
					title={t("addDialog.title")}
				/>
			}
		/>
	);
}
