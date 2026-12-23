"use client";

import { Button } from "@astryxdesign/core/Button";
import {
	CheckboxList,
	CheckboxListItem,
} from "@astryxdesign/core/CheckboxList";
import { DialogHeader } from "@astryxdesign/core/Dialog";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { Grid } from "@astryxdesign/core/Grid";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
	describeRules,
	EMPTY_WANTED_FORM,
	fromWantedForm,
	type GeneralRules,
	isPresetApplied,
	isSizeRangeValid,
	RESOLUTION_CHOICES,
	togglePreset,
	toWantedForm,
	WANTED_PRESETS,
	type WantedForm,
	type WantedPreset,
	type WantedRelease,
} from "#/shared/lib/wanted-release";
import { AdaptiveDialog } from "#/shared/ui/adaptive-dialog";

import { RuleTokens } from "./rule-tokens";

const TRACKERS = ["rutracker", "kinozal", "rutor"] as const;
const PRESETS = Object.keys(WANTED_PRESETS) as WantedPreset[];
const MAX_SIZE_GB = 1000;

type Props = {
	isOpen: boolean;
	onOpenChange: (open: boolean) => void;
	/** The Title the release is for. */
	name: string;
	rules: GeneralRules;
	/** What is waited for now. */
	wanted: WantedRelease | null;
	/**
	 * The film is on disk already: by the general rules alone the search would
	 * only bring the same thing again, so at least one own rule is needed.
	 */
	isAgain?: boolean;
	submitLabel: string;
	isPending: boolean;
	/** `null` = back to the general rules. */
	onSubmit: (wanted: WantedRelease | null) => void;
};

/** "Which release to wait for": the general rules with the person's own on top. */
export function WantedReleaseDialog({ isOpen, onOpenChange, ...form }: Props) {
	const { t } = useTranslation("watchlist");
	return (
		<AdaptiveDialog
			label={t("wanted.title")}
			sheetHeight="tall"
			isOpen={isOpen}
			maxHeight="90dvh"
			onOpenChange={onOpenChange}
			purpose="form"
			width={600}
		>
			{/* Mounted only while open, so every opening starts from the saved rules. */}
			{isOpen ? (
				<WantedReleaseForm onClose={() => onOpenChange(false)} {...form} />
			) : null}
		</AdaptiveDialog>
	);
}

function WantedReleaseForm({
	onClose,
	name,
	rules,
	wanted: initial,
	isAgain = false,
	submitLabel,
	isPending,
	onSubmit,
}: Omit<Props, "isOpen" | "onOpenChange"> & { onClose: () => void }) {
	const { t } = useTranslation("watchlist");
	const [form, setForm] = useState<WantedForm>(() => toWantedForm(initial));
	const patch = (changes: Partial<WantedForm>) =>
		setForm((current) => ({ ...current, ...changes }));

	const wanted = fromWantedForm(form);
	const isSizeValid = isSizeRangeValid(form);
	const isMissing = isAgain && wanted === null;

	const general = (value: string) => t("wanted.general", { value });
	const resolutionLabel = (choice: (typeof RESOLUTION_CHOICES)[number]) => {
		if (choice === "general") {
			return general(t("rules.minResolution", { value: rules.minResolution }));
		}
		if (choice === "4K") return "4K";
		return choice.startsWith("=")
			? t("rules.exactResolution", { value: choice.slice(1) })
			: t("rules.minResolution", { value: choice.slice(0, -1) });
	};

	return (
		<Layout
			content={
				<LayoutContent>
					<VStack gap={5}>
						<Text color="secondary" display="block" type="body">
							{isAgain ? t("wanted.introAgain") : t("wanted.intro")}
						</Text>

						<VStack gap={2}>
							<Text type="label">{t("wanted.presets")}</Text>
							<HStack gap={2} wrap="wrap">
								{PRESETS.map((preset) => (
									<ToggleButton
										isPressed={isPresetApplied(form, preset)}
										key={preset}
										label={t(`wanted.preset.${preset}`)}
										onPressedChange={() =>
											setForm((current) => togglePreset(current, preset))
										}
										size="sm"
									>
										{t(`wanted.preset.${preset}`)}
									</ToggleButton>
								))}
							</HStack>
						</VStack>

						<FormLayout>
							<Selector
								presentation="adaptive"
								label={t("wanted.resolution")}
								onChange={(value) =>
									patch({ resolution: value as WantedForm["resolution"] })
								}
								options={RESOLUTION_CHOICES.map((value) => ({
									value,
									label: resolutionLabel(value),
								}))}
								value={form.resolution}
							/>
							<Grid columns={{ minWidth: 220, max: 2 }} gap={4}>
								<Selector
									presentation="adaptive"
									label={t("wanted.hdr")}
									onChange={(value) =>
										patch({ hdr: value as WantedForm["hdr"] })
									}
									options={[
										{
											value: "general",
											label: general(
												t(
													rules.hdrOnly
														? "wanted.choice.hdr"
														: "wanted.choice.any",
												),
											),
										},
										{ value: "any", label: t("wanted.choice.any") },
										{ value: "hdr", label: t("wanted.choice.hdr") },
										{ value: "sdr", label: t("wanted.choice.sdr") },
									]}
									value={form.hdr}
								/>
								<Selector
									presentation="adaptive"
									label={t("wanted.voice")}
									onChange={(value) =>
										patch({ voice: value as WantedForm["voice"] })
									}
									options={[
										{
											value: "general",
											label: general(
												t(
													rules.requireRussianVoice
														? "wanted.choice.russian"
														: "wanted.choice.anyVoice",
												),
											),
										},
										{ value: "any", label: t("wanted.choice.anyVoice") },
										{ value: "russian", label: t("wanted.choice.russian") },
									]}
									value={form.voice}
								/>
								<NumberInput
									hasClear
									label={t("wanted.minSize")}
									max={MAX_SIZE_GB}
									min={0}
									onChange={(value: number | null) =>
										patch({ minSizeGb: value })
									}
									step={0.1}
									units={t("wanted.gb")}
									value={form.minSizeGb}
								/>
								<NumberInput
									hasClear
									label={t("wanted.maxSize")}
									max={MAX_SIZE_GB}
									min={0}
									onChange={(value: number | null) =>
										patch({ maxSizeGb: value })
									}
									status={
										isSizeValid
											? undefined
											: { type: "error", message: t("wanted.sizeError") }
									}
									step={0.1}
									units={t("wanted.gb")}
									value={form.maxSizeGb}
								/>
							</Grid>
							<TextInput
								description={t("wanted.includeHint")}
								hasClear
								label={t("wanted.include")}
								onChange={(value) => patch({ includeWords: value })}
								value={form.includeWords}
							/>
							<TextInput
								description={t("wanted.excludeHint")}
								hasClear
								label={t("wanted.exclude")}
								onChange={(value) => patch({ excludeWords: value })}
								value={form.excludeWords}
							/>
							<CheckboxList
								density="compact"
								description={t("wanted.trackersHint")}
								label={t("wanted.trackers")}
								onChange={(values) =>
									patch({
										trackers: TRACKERS.filter((item) => values.includes(item)),
									})
								}
								value={form.trackers}
							>
								{TRACKERS.map((tracker) => (
									<CheckboxListItem
										key={tracker}
										label={t(`tracker.${tracker}`)}
										value={tracker}
									/>
								))}
							</CheckboxList>
						</FormLayout>
					</VStack>
				</LayoutContent>
			}
			footer={
				<LayoutFooter hasDivider>
					<VStack gap={3}>
						{isMissing ? (
							<Text color="secondary" type="supporting">
								{t("wanted.required")}
							</Text>
						) : (
							<HStack gap={2} vAlign="center" wrap="wrap">
								<Text type="label">{t("wanted.result")}</Text>
								<RuleTokens labels={describeRules(rules, wanted, t)} />
							</HStack>
						)}
						<HStack gap={2} hAlign="end" wrap="wrap">
							<Button
								isDisabled={wanted === null}
								label={t("wanted.reset")}
								onClick={() => setForm(EMPTY_WANTED_FORM)}
								variant="ghost"
							/>
							<Button
								label={t("wanted.cancel")}
								onClick={onClose}
								variant="secondary"
							/>
							<Button
								isDisabled={!isSizeValid || isMissing}
								isLoading={isPending}
								label={submitLabel}
								onClick={() => onSubmit(wanted)}
								variant="primary"
							/>
						</HStack>
					</VStack>
				</LayoutFooter>
			}
			header={
				<DialogHeader
					onOpenChange={onClose}
					subtitle={name}
					title={t("wanted.title")}
				/>
			}
		/>
	);
}
