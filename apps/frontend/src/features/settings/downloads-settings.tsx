"use client";

import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import {
	MetadataList,
	MetadataListItem,
} from "@astryxdesign/core/MetadataList";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector, type SelectorOptionType } from "@astryxdesign/core/Selector";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import type { AppRouter } from "@brotracker/backend/appRouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { Clapperboard, Folder, Plus, Trash2, Tv } from "lucide-react";
import { useTranslation } from "react-i18next";

import { bpsToMb, mbToBpsPreserving } from "#/shared/lib/speed-limit";
import { renderSubfolder } from "#/shared/lib/subfolder-template";
import { trpc } from "#/shared/lib/trpc";

import { SaveBar } from "./save-bar";
import { SettingsPage, SettingsPanel, SettingsPending } from "./settings-page";
import { useSettingsDraft } from "./use-settings-draft";

type DownloadsData =
	inferRouterOutputs<AppRouter>["settings"]["downloads"]["get"];
type PresetDraft = DownloadsData["presets"][number];
type PresetKind = PresetDraft["kind"];

const KIND_ICON = { films: Clapperboard, tv: Tv, other: Folder } as const;

function toDraft(data: DownloadsData) {
	return {
		presets: data.presets,
		downloadMb: bpsToMb(data.limits.downloadBps),
		uploadMb: bpsToMb(data.limits.uploadBps),
	};
}

function PresetCard({
	preset,
	root,
	canRemove,
	onChange,
	onRemove,
}: {
	preset: PresetDraft;
	root: string;
	canRemove: boolean;
	onChange: (patch: Partial<PresetDraft>) => void;
	onRemove: () => void;
}) {
	const { t } = useTranslation("settings");
	const kindOptions: SelectorOptionType[] = [
		{ value: "films", label: t("downloads.kindFilms") },
		{ value: "tv", label: t("downloads.kindTv") },
		{ value: "other", label: t("downloads.kindOther") },
	];
	const sample =
		preset.kind === "tv"
			? { title: t("downloads.sampleTv"), year: 2017 }
			: { title: t("downloads.sampleFilm"), year: 2021 };
	const example = [
		root,
		preset.relativePath.trim(),
		renderSubfolder(preset.subfolderTemplate, sample, ""),
	]
		.filter(Boolean)
		.join("/");

	return (
		<Card height="100%" padding={4} variant="muted" width="100%">
			<VStack gap={3} width="100%">
				<HStack gap={2} vAlign="center" width="100%">
					<Icon icon={KIND_ICON[preset.kind]} size="sm" color="secondary" />
					<StackItem size="fill">
						<Heading level={3}>
							{preset.name.trim() || t("downloads.presetUntitled")}
						</Heading>
					</StackItem>
					<IconButton
						icon={<Icon icon={Trash2} size="sm" />}
						isDisabled={!canRemove}
						label={t("downloads.removePreset")}
						onClick={onRemove}
						size="sm"
						tooltip={t("downloads.removePreset")}
						variant="ghost"
					/>
				</HStack>
				<Grid columns={{ minWidth: 140, max: 2 }} gap={3}>
					<TextInput
						label={t("downloads.presetName")}
						onChange={(name) => onChange({ name })}
						value={preset.name}
						width="100%"
					/>
					<Selector
						presentation="adaptive"
						label={t("downloads.presetKind")}
						onChange={(value) => onChange({ kind: value as PresetKind })}
						options={kindOptions}
						value={preset.kind}
						width="100%"
					/>
				</Grid>
				<TextInput
					description={t("downloads.presetPathDescription")}
					label={t("downloads.presetPath")}
					onChange={(relativePath) => onChange({ relativePath })}
					value={preset.relativePath}
					width="100%"
				/>
				<TextInput
					description={t("downloads.subfolderDescription")}
					label={t("downloads.subfolderTemplate")}
					onChange={(subfolderTemplate) => onChange({ subfolderTemplate })}
					placeholder="{title} ({year})"
					value={preset.subfolderTemplate}
					width="100%"
				/>
				<VStack gap={0.5}>
					<Text type="supporting">{t("downloads.example")}</Text>
					<Text className="break-all" type="code">
						{example}
					</Text>
				</VStack>
			</VStack>
		</Card>
	);
}

export function DownloadsSettings() {
	const { t } = useTranslation("settings");
	const queryClient = useQueryClient();
	const settingsQuery = useQuery(trpc.settings.downloads.get.queryOptions());
	const data = settingsQuery.data;
	const { draft, isDirty, update, reset } = useSettingsDraft(data, toDraft);

	const saveMutation = useMutation({
		...trpc.settings.downloads.set.mutationOptions(),
		onSuccess: async (saved) => {
			const queryKey = trpc.settings.downloads.get.queryKey();
			queryClient.setQueryData(
				queryKey,
				(current) => current && { ...current, ...saved },
			);
			reset();
			await queryClient.invalidateQueries({ queryKey });
		},
	});

	const page = {
		title: t("downloads.title"),
		description: t("downloads.description"),
	};

	if (!data || !draft || settingsQuery.isError) {
		return (
			<SettingsPage {...page}>
				<SettingsPending
					error={settingsQuery.error}
					errorTitle={t("downloads.loadFailed")}
				/>
			</SettingsPage>
		);
	}

	const { presets } = draft;

	const updatePreset = (id: string, patch: Partial<PresetDraft>) =>
		update((current) => ({
			...current,
			presets: current.presets.map((preset) =>
				preset.id === id ? { ...preset, ...patch } : preset,
			),
		}));

	const addPreset = () =>
		update((current) => ({
			...current,
			presets: [
				...current.presets,
				{
					id: crypto.randomUUID(),
					name: "",
					relativePath: "",
					kind: "other",
					subfolderTemplate: "",
				},
			],
		}));

	const removePreset = (id: string) =>
		update((current) => ({
			...current,
			presets: current.presets.filter((preset) => preset.id !== id),
		}));

	const onSave = () =>
		saveMutation.mutate({
			presets,
			limits: {
				downloadBps: mbToBpsPreserving(
					draft.downloadMb,
					data.limits.downloadBps,
				),
				uploadBps: mbToBpsPreserving(draft.uploadMb, data.limits.uploadBps),
			},
		});

	const canSave =
		presets.length > 0 &&
		presets.every(
			(preset) =>
				preset.name.trim() !== "" && preset.relativePath.trim() !== "",
		);

	return (
		<SettingsPage
			{...page}
			footer={
				<SaveBar
					isDirty={isDirty}
					canSave={canSave}
					blockedReason={t("downloads.incomplete")}
					save={saveMutation}
					onSave={onSave}
					onDiscard={reset}
				/>
			}
		>
			<SettingsPanel
				title={t("downloads.presetsTitle")}
				description={t("downloads.presetsDescription")}
				headerEnd={
					<Button
						icon={<Icon icon={Plus} size="sm" />}
						label={t("downloads.addPreset")}
						onClick={addPreset}
						variant="secondary"
					/>
				}
			>
				<Grid columns={{ minWidth: 300, max: 3 }} gap={4}>
					{presets.map((preset) => (
						<PresetCard
							key={preset.id}
							preset={preset}
							root={data.root}
							canRemove={presets.length > 1}
							onChange={(patch) => updatePreset(preset.id, patch)}
							onRemove={() => removePreset(preset.id)}
						/>
					))}
				</Grid>
			</SettingsPanel>

			<Grid columns={{ minWidth: 300, max: 2 }} gap={4}>
				<SettingsPanel
					title={t("downloads.limitsTitle")}
					description={t("downloads.limitsDescription")}
				>
					<Grid columns={{ minWidth: 160, max: 2 }} gap={3}>
						<NumberInput
							hasClear
							label={t("downloads.limitDownload")}
							min={0}
							onChange={(downloadMb) => update({ downloadMb })}
							placeholder={t("downloads.limitUnlimited")}
							units={t("downloads.limitUnit")}
							value={draft.downloadMb}
							width="100%"
						/>
						<NumberInput
							hasClear
							label={t("downloads.limitUpload")}
							min={0}
							onChange={(uploadMb) => update({ uploadMb })}
							placeholder={t("downloads.limitUnlimited")}
							units={t("downloads.limitUnit")}
							value={draft.uploadMb}
							width="100%"
						/>
					</Grid>
				</SettingsPanel>
				<SettingsPanel
					title={t("downloads.engineTitle")}
					description={t("downloads.engineDescription")}
				>
					<MetadataList>
						<MetadataListItem label={t("downloads.root")}>
							<Text className="break-all" type="code">
								{data.root}
							</Text>
						</MetadataListItem>
						<MetadataListItem label={t("downloads.port")}>
							<Text type="code">{data.listenPort}</Text>
						</MetadataListItem>
					</MetadataList>
				</SettingsPanel>
			</Grid>
		</SettingsPage>
	);
}
