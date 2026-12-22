"use client";

import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import {
	pixel,
	proportional,
	Table,
	type TableColumn,
	useTableSelection,
	useTableSelectionState,
} from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useToast } from "@astryxdesign/core/Toast";
import type { AppRouter } from "@brotracker/backend/appRouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import type { TFunction } from "i18next";
import { ArrowRight, Play, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { trpc } from "#/shared/lib/trpc";

import { hasEngineActions } from "./qb-migration-items";

type ScanResult = inferRouterOutputs<AppRouter>["qbMigration"]["scan"];
type PlannedItem = ScanResult["items"][number];
type StatusResult = inferRouterOutputs<AppRouter>["qbMigration"]["status"];
type MigrationItemResult = StatusResult["items"][number];

type PlanRow = PlannedItem & Record<string, unknown>;
type ProgressRow = MigrationItemResult & Record<string, unknown>;

type MappingDraft = { id: string; from: string; to: string };

function toMappingDrafts(
	mappings: { from: string; to: string }[],
): MappingDraft[] {
	return mappings.map((mapping) => ({ id: crypto.randomUUID(), ...mapping }));
}

/** Drops drafts with an empty side — the backend schema requires non-empty paths. */
function toValidMappings(
	drafts: MappingDraft[],
): { from: string; to: string }[] {
	return drafts
		.filter((draft) => draft.from.trim() !== "" && draft.to.trim() !== "")
		.map((draft) => ({ from: draft.from.trim(), to: draft.to.trim() }));
}

function planStatusLabel(item: PlannedItem, t: TFunction<"settings">): string {
	return t(`qbMigration.itemStatus.${item.status}`);
}

function progressStatusLabel(
	item: MigrationItemResult,
	t: TFunction<"settings">,
): string {
	switch (item.status) {
		case "pending":
		case "running":
			return t("qbMigration.progressStatus.checking");
		case "done":
			return t("qbMigration.progressStatus.done");
		case "partial":
			return t("qbMigration.progressStatus.partial", {
				percent: item.foundPercent ?? 0,
			});
		case "missing":
			return t("qbMigration.progressStatus.missing");
		case "failed":
			return t("qbMigration.progressStatus.failed", {
				error: item.error ?? "",
			});
		case "skipped":
			return t("qbMigration.progressStatus.skipped");
	}
}

const MAPPING_COLUMN_WIDTH = 320;

export function QbMigrationWizard() {
	const { t } = useTranslation(["settings", "common"]);
	const toast = useToast();
	const queryClient = useQueryClient();

	const scanQuery = useQuery(trpc.qbMigration.scan.queryOptions());
	const configured = scanQuery.data?.configured === true;

	const [mappingDrafts, setMappingDrafts] = useState<MappingDraft[]>([]);
	const [debouncedMappings, setDebouncedMappings] = useState<
		{ from: string; to: string }[]
	>([]);
	const [isSeeded, setIsSeeded] = useState(false);

	const [selectedKeys, setSelectedKeys] = useState<Set<string>>(
		() => new Set(),
	);
	const defaultedRef = useRef<Set<string>>(new Set());
	const [handledHashes, setHandledHashes] = useState<Set<string>>(
		() => new Set(),
	);
	const [isRemoveFromQbOpen, setIsRemoveFromQbOpen] = useState(false);

	useEffect(() => {
		if (isSeeded || !scanQuery.data?.configured) {
			return;
		}
		const drafts = toMappingDrafts(scanQuery.data.mappings);
		setMappingDrafts(drafts);
		setDebouncedMappings(toValidMappings(drafts));
		setIsSeeded(true);
	}, [scanQuery.data, isSeeded]);

	// Debounce mapping edits before re-querying `plan` with them.
	useEffect(() => {
		if (!isSeeded) {
			return;
		}
		const timer = setTimeout(() => {
			setDebouncedMappings(toValidMappings(mappingDrafts));
		}, 500);
		return () => clearTimeout(timer);
	}, [mappingDrafts, isSeeded]);

	const planQuery = useQuery({
		...trpc.qbMigration.plan.queryOptions({ mappings: debouncedMappings }),
		enabled: configured && isSeeded,
	});

	const statusQuery = useQuery({
		...trpc.qbMigration.status.queryOptions(),
		enabled: configured,
		refetchInterval: (query) => (query.state.data?.running ? 2000 : false),
	});

	const runMutation = useMutation(trpc.qbMigration.run.mutationOptions());
	const resumeMutation = useMutation(trpc.engine.resume.mutationOptions());
	const deleteMutation = useMutation(trpc.engine.delete.mutationOptions());
	const removeFromQbMutation = useMutation(
		trpc.qbMigration.removeFromQb.mutationOptions(),
	);
	const finishMutation = useMutation(trpc.qbMigration.finish.mutationOptions());

	const planRows: PlanRow[] = (
		planQuery.data?.items ??
		scanQuery.data?.items ??
		[]
	).map((item) => ({ ...item }));

	// Auto-check items that just became `ready`, without re-checking one the
	// user manually unchecked.
	useEffect(() => {
		if (planRows.length === 0) {
			return;
		}
		setSelectedKeys((current) => {
			let changed = false;
			const next = new Set(current);
			for (const row of planRows) {
				if (row.status === "ready" && !defaultedRef.current.has(row.hash)) {
					defaultedRef.current.add(row.hash);
					if (!next.has(row.hash)) {
						next.add(row.hash);
						changed = true;
					}
				}
			}
			return changed ? next : current;
		});
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [planRows.map((row) => `${row.hash}:${row.status}`).join(",")]);

	const { selectionConfig } = useTableSelectionState<PlanRow>({
		data: planRows,
		idKey: "hash",
		selectedKeys,
		setSelectedKeys,
		getIsItemSelectable: (item) => item.status === "ready",
	});
	const selection = useTableSelection<PlanRow>({
		...selectionConfig,
		getRowLabel: (item) => item.name,
	});

	const readyHashes = new Set(
		planRows.filter((row) => row.status === "ready").map((row) => row.hash),
	);
	const selectedReadyHashes = [...selectedKeys].filter((hash) =>
		readyHashes.has(hash),
	);

	const statusItems = statusQuery.data?.items ?? [];
	const isRunning = statusQuery.data?.running ?? false;
	const hasStarted = statusItems.length > 0;

	const progressRows: ProgressRow[] = statusItems.map((item) => ({
		...item,
	}));

	const updateMapping = (id: string, patch: Partial<MappingDraft>) => {
		setMappingDrafts((current) =>
			current.map((draft) =>
				draft.id === id ? { ...draft, ...patch } : draft,
			),
		);
	};

	const addMapping = () => {
		setMappingDrafts((current) => [
			...current,
			{ id: crypto.randomUUID(), from: "", to: "" },
		]);
	};

	const removeMapping = (id: string) => {
		setMappingDrafts((current) => current.filter((draft) => draft.id !== id));
	};

	const handleMigrate = () => {
		runMutation.mutate(
			{
				mappings: toValidMappings(mappingDrafts),
				hashes: selectedReadyHashes,
			},
			{
				onSuccess: () => {
					void statusQuery.refetch();
				},
				onError: (error) => {
					toast({
						type: "error",
						body: error.message || t("qbMigration.migrateFailed"),
					});
				},
			},
		);
	};

	const handleResumeItem = (item: ProgressRow) => {
		resumeMutation.mutate(
			{ id: item.hash },
			{
				onSuccess: () => {
					setHandledHashes((current) => new Set(current).add(item.hash));
				},
				onError: (error) => {
					toast({
						type: "error",
						body: error.message || t("qbMigration.resumeFailed"),
					});
				},
			},
		);
	};

	const handleRemoveItem = (item: ProgressRow) => {
		deleteMutation.mutate(
			{ id: item.hash, deleteFiles: false },
			{
				onSuccess: () => {
					setHandledHashes((current) => new Set(current).add(item.hash));
				},
				onError: (error) => {
					toast({
						type: "error",
						body: error.message || t("qbMigration.removeFailed"),
					});
				},
			},
		);
	};

	const removableFromQb = progressRows.filter(
		(item) => item.status === "done" || item.status === "partial",
	);

	const handleConfirmRemoveFromQb = () => {
		setIsRemoveFromQbOpen(false);
		removeFromQbMutation.mutate(
			{ hashes: removableFromQb.map((item) => item.hash) },
			{
				onSuccess: () => {
					toast({ body: t("qbMigration.removeFromQb") });
				},
				onError: (error) => {
					toast({
						type: "error",
						body: error.message || t("qbMigration.removeFromQbFailed"),
					});
				},
			},
		);
	};

	const handleFinish = () => {
		finishMutation.mutate(undefined, {
			onSuccess: async () => {
				await queryClient.invalidateQueries({
					queryKey: trpc.qbMigration.scan.queryKey(),
				});
			},
			onError: (error) => {
				toast({
					type: "error",
					body: error.message || t("qbMigration.finishFailed"),
				});
			},
		});
	};

	if (scanQuery.isLoading) {
		return <Spinner label={t("loading", { ns: "common" })} />;
	}

	if (scanQuery.isError) {
		return (
			<Banner
				description={scanQuery.error.message}
				status="error"
				title={t("qbMigration.scanFailedTitle")}
			/>
		);
	}

	if (!configured) {
		return null;
	}

	const planColumns: TableColumn<PlanRow>[] = [
		{
			key: "name",
			header: t("qbMigration.columns.name"),
			width: proportional(1),
			renderCell: (item) => (
				<Text hasTruncateTooltip maxLines={1} type="body">
					{item.name}
				</Text>
			),
		},
		{
			key: "path",
			header: t("qbMigration.columns.path"),
			width: proportional(1),
			renderCell: (item) => (
				<Text hasTruncateTooltip maxLines={1} type="supporting">
					{item.contentPath}
				</Text>
			),
		},
		{
			key: "status",
			header: t("qbMigration.columns.status"),
			width: pixel(200),
			renderCell: (item) => (
				<Text type="supporting">{planStatusLabel(item, t)}</Text>
			),
		},
	];

	const progressColumns: TableColumn<ProgressRow>[] = [
		{
			key: "name",
			header: t("qbMigration.columns.name"),
			width: proportional(1),
			renderCell: (item) => (
				<Text hasTruncateTooltip maxLines={1} type="body">
					{item.name}
				</Text>
			),
		},
		{
			key: "status",
			header: t("qbMigration.columns.status"),
			width: pixel(220),
			renderCell: (item) => (
				<Text type="supporting">{progressStatusLabel(item, t)}</Text>
			),
		},
		{
			key: "actions",
			header: t("qbMigration.columns.actions"),
			width: pixel(160),
			align: "center",
			renderCell: (item) => {
				if (
					isRunning ||
					handledHashes.has(item.hash) ||
					!hasEngineActions(item.status)
				) {
					return null;
				}
				return (
					<HStack gap={1} hAlign="center" width="100%">
						<IconButton
							icon={<Icon color="success" icon={Play} size="sm" />}
							label={t("qbMigration.resume")}
							onClick={() => handleResumeItem(item)}
							size="sm"
							tooltip={t("qbMigration.resume")}
							variant="ghost"
						/>
						<IconButton
							icon={<Icon color="error" icon={Trash2} size="sm" />}
							label={t("qbMigration.remove")}
							onClick={() => handleRemoveItem(item)}
							size="sm"
							tooltip={t("qbMigration.remove")}
							variant="ghost"
						/>
					</HStack>
				);
			},
		},
	];

	return (
		<Card elevation="low" padding={5} width="100%">
			<VStack gap={4} width="100%">
				<VStack gap={1}>
					<Heading level={2}>{t("qbMigration.title")}</Heading>
					<Text type="supporting">
						{t("qbMigration.foundCount", {
							count: scanQuery.data?.items.length ?? 0,
						})}
					</Text>
				</VStack>

				{!hasStarted ? (
					<>
						<VStack gap={3} width="100%">
							<Text type="label">{t("qbMigration.mappingsTitle")}</Text>
							{mappingDrafts.map((draft) => (
								<HStack key={draft.id} gap={2} vAlign="end" width="100%">
									<TextInput
										label={t("qbMigration.mappingFrom")}
										onChange={(value) =>
											updateMapping(draft.id, { from: value })
										}
										value={draft.from}
										width={MAPPING_COLUMN_WIDTH}
									/>
									<Icon color="tertiary" icon={ArrowRight} size="sm" />
									<TextInput
										label={t("qbMigration.mappingTo")}
										onChange={(value) => updateMapping(draft.id, { to: value })}
										value={draft.to}
										width={MAPPING_COLUMN_WIDTH}
									/>
									<IconButton
										icon={<Icon icon={Trash2} size="sm" />}
										label={t("qbMigration.removeMapping")}
										onClick={() => removeMapping(draft.id)}
										variant="ghost"
									/>
								</HStack>
							))}
							<Button
								label={t("qbMigration.addMapping")}
								onClick={addMapping}
								variant="secondary"
							/>
						</VStack>

						<Table
							columns={planColumns}
							data={planRows}
							density="compact"
							dividers="grid"
							idKey="hash"
							plugins={{ selection }}
							textOverflow="truncate"
						/>

						<HStack gap={2} wrap="wrap">
							<Button
								isDisabled={
									selectedReadyHashes.length === 0 || runMutation.isPending
								}
								isLoading={runMutation.isPending}
								label={t("qbMigration.migrateButton", {
									count: selectedReadyHashes.length,
								})}
								onClick={handleMigrate}
								variant="primary"
							/>
						</HStack>
					</>
				) : (
					<>
						<VStack gap={2} width="100%">
							<Text type="label">{t("qbMigration.progressTitle")}</Text>
							<Table
								columns={progressColumns}
								data={progressRows}
								density="compact"
								dividers="grid"
								idKey="hash"
								textOverflow="truncate"
							/>
						</VStack>

						{!isRunning ? (
							<HStack gap={2} wrap="wrap">
								<Button
									isDisabled={
										removableFromQb.length === 0 ||
										removeFromQbMutation.isPending
									}
									isLoading={removeFromQbMutation.isPending}
									label={t("qbMigration.removeFromQb")}
									onClick={() => setIsRemoveFromQbOpen(true)}
									variant="secondary"
								/>
								<Button
									isDisabled={finishMutation.isPending}
									isLoading={finishMutation.isPending}
									label={t("qbMigration.finish")}
									onClick={handleFinish}
									variant="primary"
								/>
							</HStack>
						) : null}
					</>
				)}
			</VStack>

			<AlertDialog
				actionLabel={t("qbMigration.removeFromQbDialog.action")}
				cancelLabel={t("qbMigration.removeFromQbDialog.cancel")}
				description={t("qbMigration.removeFromQbDialog.description", {
					count: removableFromQb.length,
				})}
				isActionLoading={removeFromQbMutation.isPending}
				isOpen={isRemoveFromQbOpen}
				onAction={handleConfirmRemoveFromQb}
				onOpenChange={setIsRemoveFromQbOpen}
				title={t("qbMigration.removeFromQbDialog.title")}
			/>
		</Card>
	);
}
