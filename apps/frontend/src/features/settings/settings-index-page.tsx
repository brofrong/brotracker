"use client";

import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { Navigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { SettingsNav } from "./settings-nav";
import { useSettingsCompact } from "./use-settings-compact";

/** `/settings`: the list of sections on a narrow screen, the first section on a wide one. */
export function SettingsIndexPage() {
	const { t } = useTranslation("settings");
	const isCompact = useSettingsCompact();

	if (!isCompact) {
		return <Navigate to="/settings/profile" replace />;
	}

	return (
		<VStack gap={5} padding={4} width="100%">
			<Heading level={1}>{t("title")}</Heading>
			<SettingsNav active={undefined} isDrillDown />
		</VStack>
	);
}
