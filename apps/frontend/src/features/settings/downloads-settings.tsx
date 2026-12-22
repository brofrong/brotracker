"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector, type SelectorOptionType } from "@astryxdesign/core/Selector";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { trpc } from "#/shared/lib/trpc";

import { QbMigrationWizard } from "./qb-migration-wizard";
import type { StatusMessage } from "./settings-shared";

type PresetKind = "films" | "tv" | "other";

type PresetDraft = {
	id: string;
	name: string;
	relativePath: string;
	kind: PresetKind;
	subfolderTemplate: string;
};

/** The engine's limits are bytes/s; this form edits them as MB/s (empty = unlimited). */
const BYTES_PER_MB = 1024 * 1024;

function bpsToMb(bps: number | null): number | null {
	return bps == null ? null : bps / BYTES_PER_MB;
}

function mbToBps(mb: number | null): number | null {
	return mb == null ? null : Math.round(mb * BYTES_PER_MB);
}

export function DownloadsSettings() {
	const { t } = useTranslation(["settings", "common"]);
	const queryClient = useQueryClient();
	const settingsQuery = useQuery(trpc.settings.downloads.get.queryOptions());

	const [presets, setPresets] = useState<PresetDraft[]>([]);
	const [downloadMb, setDownloadMb] = useState<number | null>(null);
	const [uploadMb, setUploadMb] = useState<number | null>(null);
	const [message, setMessage] = useState<StatusMessage>(null);

	useEffect(() => {
		if (!settingsQuery.data) {
			return;
		}
		setPresets(settingsQuery.data.presets);
		setDownloadMb(bpsToMb(settingsQuery.data.limits.downloadBps));
		setUploadMb(bpsToMb(settingsQuery.data.limits.uploadBps));
	}, [settingsQuery.data]);

	const saveMutation = useMutation({
		...trpc.settings.downloads.set.mutationOptions(),
		onSuccess: async (data) => {
			await queryClient.invalidateQueries({
				queryKey: trpc.settings.downloads.get.queryKey(),
			});
			setPresets(data.presets);
			setDownloadMb(bpsToMb(data.limits.downloadBps));
			setUploadMb(bpsToMb(data.limits.uploadBps));
			setMessage({ status: "success", text: t("saved", { ns: "common" }) });
		},
		onError: (error) => {
			setMessage({
				status: "error",
				text: error.message || t("saveFailed", { ns: "common" }),
			});
		},
	});

	const updatePreset = (id: string, patch: Partial<PresetDraft>) => {
		setPresets((current) =>
			current.map((preset) =>
				preset.id === id ? { ...preset, ...patch } : preset,
			),
		);
	};

	const addPreset = () => {
		setPresets((current) => [
			...current,
			{
				id: crypto.randomUUID(),
				name: "",
				relativePath: "",
				kind: "other",
				subfolderTemplate: "",
			},
		]);
	};

	const removePreset = (id: string) => {
		setPresets((current) => current.filter((preset) => preset.id !== id));
	};

	const onSave = () => {
		setMessage(null);
		saveMutation.mutate({
			presets,
			limits: {
				downloadBps: mbToBps(downloadMb),
				uploadBps: mbToBps(uploadMb),
			},
		});
	};

	if (settingsQuery.isLoading) {
		return <Spinner label={t("loading", { ns: "common" })} />;
	}

	if (settingsQuery.isError) {
		return (
			<Banner
				description={settingsQuery.error.message}
				status="error"
				title={t("downloads.loadFailed")}
			/>
		);
	}

	const data = settingsQuery.data;
	const canSave =
		presets.length > 0 &&
		presets.every(
			(preset) =>
				preset.name.trim() !== "" && preset.relativePath.trim() !== "",
		);

	const kindOptions: SelectorOptionType[] = [
		{ value: "films", label: t("downloads.kindFilms") },
		{ value: "tv", label: t("downloads.kindTv") },
		{ value: "other", label: t("downloads.kindOther") },
	];

	return (
		<VStack gap={6} width="100%">
			<Card elevation="low" padding={5} width="100%">
				<VStack gap={4} width="100%">
					<VStack gap={1}>
						<Heading level={2}>{t("downloads.title")}</Heading>
						<Text type="supporting">{t("downloads.description")}</Text>
					</VStack>

					<FormLayout>
						<TextInput
							isReadOnly
							label={t("downloads.root")}
							value={data?.root ?? ""}
							width="100%"
						/>
						<TextInput
							isReadOnly
							label={t("downloads.port")}
							value={data ? String(data.listenPort) : ""}
							width="100%"
						/>
					</FormLayout>

					<VStack gap={3} width="100%">
						<Text type="label">{t("downloads.presetsTitle")}</Text>
						{presets.map((preset) => (
							<HStack key={preset.id} gap={2} vAlign="end" width="100%">
								<TextInput
									label={t("downloads.presetName")}
									onChange={(value) => updatePreset(preset.id, { name: value })}
									value={preset.name}
									width="100%"
								/>
								<TextInput
									label={t("downloads.presetPath")}
									onChange={(value) =>
										updatePreset(preset.id, { relativePath: value })
									}
									value={preset.relativePath}
									width="100%"
								/>
								<TextInput
									label={t("downloads.subfolderTemplate")}
									onChange={(value) =>
										updatePreset(preset.id, { subfolderTemplate: value })
									}
									placeholder="{title} ({year})"
									value={preset.subfolderTemplate}
									width="100%"
								/>
								<Selector
									label={t("downloads.presetKind")}
									onChange={(value) =>
										updatePreset(preset.id, { kind: value as PresetKind })
									}
									options={kindOptions}
									value={preset.kind}
									width={160}
								/>
								<IconButton
									icon={<Icon icon={Trash2} size="sm" />}
									isDisabled={presets.length <= 1}
									label={t("downloads.removePreset")}
									onClick={() => removePreset(preset.id)}
									variant="ghost"
								/>
							</HStack>
						))}
						<Button
							icon={<Icon icon={Plus} size="sm" />}
							label={t("downloads.addPreset")}
							onClick={addPreset}
							variant="secondary"
						/>
					</VStack>

					<FormLayout>
						<NumberInput
							hasClear
							label={t("downloads.limitDownload")}
							min={0}
							onChange={setDownloadMb}
							placeholder={t("downloads.limitUnlimited")}
							units={t("downloads.limitUnit")}
							value={downloadMb}
							width="100%"
						/>
						<NumberInput
							hasClear
							label={t("downloads.limitUpload")}
							min={0}
							onChange={setUploadMb}
							placeholder={t("downloads.limitUnlimited")}
							units={t("downloads.limitUnit")}
							value={uploadMb}
							width="100%"
						/>
					</FormLayout>

					{message ? (
						<Banner status={message.status} title={message.text} />
					) : null}

					<HStack gap={2} wrap="wrap">
						<Button
							isDisabled={!canSave || saveMutation.isPending}
							isLoading={saveMutation.isPending}
							label={t("save", { ns: "common" })}
							onClick={onSave}
							variant="primary"
						/>
					</HStack>
				</VStack>
			</Card>
			<QbMigrationWizard />
		</VStack>
	);
}
