"use client";

import { useTranslation } from "react-i18next";

import { LocaleToggle } from "#/shared/ui/LocaleToggle";
import { ThemeToggle } from "#/shared/ui/ThemeToggle";

import { SettingsGroup, SettingsPage } from "./settings-page";

export function AppearanceSettings() {
	const { t } = useTranslation("settings");

	return (
		<SettingsPage
			title={t("appearance.title")}
			description={t("appearance.description")}
		>
			<SettingsGroup
				title={t("appearance.theme.title")}
				description={t("appearance.theme.description")}
			>
				<ThemeToggle />
			</SettingsGroup>
			<SettingsGroup
				title={t("appearance.locale.title")}
				description={t("appearance.locale.description")}
			>
				<LocaleToggle />
			</SettingsGroup>
		</SettingsPage>
	);
}
