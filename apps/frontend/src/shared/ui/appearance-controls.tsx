"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { Center } from "@astryxdesign/core/Center";
import {
	SegmentedControl,
	SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { SelectableCard } from "@astryxdesign/core/SelectableCard";
import { SelectableCardGroup } from "@astryxdesign/core/SelectableCardGroup";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Check, Moon, Sun, SunMoon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { ACCENT_PRESETS, accentColor, parseAccent } from "#/shared/lib/accent";
import {
	type StoredThemeMode,
	useAccent,
	useThemeMode,
} from "#/shared/ui/theme-provider";

const CUSTOM = "custom";

/** Color mode and accent color of the app, for any settings page. */
export function AppearanceControls() {
	return (
		<VStack gap={5} width="100%">
			<ThemeModeControl />
			<AccentControl />
		</VStack>
	);
}

function ThemeModeControl() {
	const { storedMode, setStoredMode } = useThemeMode();
	const { t } = useTranslation("common");
	const { isMobile } = useAppShellMobile();
	// On a phone the icons would cut the labels short.
	const icon = (Glyph: typeof Sun) =>
		isMobile ? undefined : <Glyph size={16} />;

	return (
		<SegmentedControl
			label={t("theme.label")}
			layout="fill"
			value={storedMode}
			onChange={(value) => setStoredMode(value as StoredThemeMode)}
		>
			<SegmentedControlItem
				value="light"
				label={t("theme.light")}
				icon={icon(Sun)}
			/>
			<SegmentedControlItem
				value="dark"
				label={t("theme.dark")}
				icon={icon(Moon)}
			/>
			<SegmentedControlItem
				value="auto"
				label={t("theme.system")}
				icon={icon(SunMoon)}
			/>
		</SegmentedControl>
	);
}

function AccentControl() {
	const { accent, setAccent } = useAccent();
	const { t } = useTranslation("appearance");
	const isPreset = ACCENT_PRESETS.some((preset) => preset.id === accent);
	const color = accentColor(accent);

	return (
		<VStack gap={3} width="100%">
			<SelectableCardGroup
				label={t("accent.label")}
				description={t("accent.description")}
				value={isPreset ? accent : CUSTOM}
				// Custom starts from the color on screen, so nothing jumps.
				onChange={(value) => setAccent(value === CUSTOM ? color : value)}
			>
				{ACCENT_PRESETS.map((preset) => (
					<AccentCard
						key={preset.id}
						color={preset.color}
						label={t(`accent.presets.${preset.id}`)}
						value={preset.id}
					/>
				))}
				<AccentCard
					color={isPreset ? null : color}
					label={t("accent.custom")}
					value={CUSTOM}
				/>
			</SelectableCardGroup>
			{isPreset ? null : <CustomColorField color={color} onPick={setAccent} />}
		</VStack>
	);
}

function AccentCard({
	color,
	label,
	value,
}: {
	/** `null` draws the color wheel: no custom color is chosen yet. */
	color: string | null;
	label: string;
	value: string;
}) {
	return (
		<SelectableCard
			label={label}
			padding={2}
			value={value}
			renderIndicator={({ state }) => (
				<Center
					className={
						color
							? "size-6 rounded-full text-on-accent"
							: "size-6 rounded-full bg-conic/[in_hsl_longer_hue] from-red-500 to-red-500"
					}
					// The swatch shows data (the color on offer), not a theme color.
					style={color ? { backgroundColor: color } : undefined}
				>
					{state === "checked" ? <Check aria-hidden size={14} /> : null}
				</Center>
			)}
		>
			<Text type="label">{label}</Text>
		</SelectableCard>
	);
}

function CustomColorField({
	color,
	onPick,
}: {
	color: string;
	onPick: (color: string) => void;
}) {
	const { t } = useTranslation("appearance");
	// What is being typed; `null` shows the current color.
	const [draft, setDraft] = useState<string | null>(null);
	const isInvalid =
		draft != null && parseAccent(draft)?.startsWith("#") !== true;

	return (
		<HStack gap={2} vAlign="end">
			<input
				aria-label={t("accent.picker")}
				className="h-(--size-element-md) w-12 cursor-pointer rounded-lg"
				onChange={(event) => {
					setDraft(null);
					onPick(event.target.value);
				}}
				type="color"
				value={color}
			/>
			<TextInput
				label={t("accent.hex")}
				hasSpellCheck={false}
				onBlur={() => setDraft(null)}
				onChange={(value) => {
					setDraft(value);
					// Wait for all six digits: `#abc` on the way to `#abcdef` is a color too.
					const parsed =
						value.replace("#", "").trim().length === 6
							? parseAccent(value)
							: null;
					if (parsed) {
						onPick(parsed);
					}
				}}
				status={
					isInvalid
						? { type: "error", message: t("accent.invalid") }
						: undefined
				}
				value={draft ?? color}
				width="12rem"
			/>
		</HStack>
	);
}
