"use client";

import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { env } from "#/shared/lib/env";

import { RouterLinks } from "./settings-link";
import {
	SETTINGS_GROUPS,
	SETTINGS_SECTIONS,
	type SettingsSection,
} from "./settings-sections";

/**
 * Grouped list of settings sections: a side column on a wide screen, a screen of
 * its own (`isDrillDown`) on a narrow one.
 */
export function SettingsNav({
	active,
	isDrillDown = false,
}: {
	active: SettingsSection | undefined;
	isDrillDown?: boolean;
}) {
	const { t } = useTranslation("settings");

	return (
		<RouterLinks>
			<VStack gap={5} width="100%">
				{SETTINGS_GROUPS.map((group) => {
					const sections = SETTINGS_SECTIONS.filter(
						(section) => section.group === group,
					);
					if (sections.length === 0) {
						return null;
					}
					return (
						<List
							key={group}
							density={isDrillDown ? "balanced" : "compact"}
							hasDividers={isDrillDown}
							edge="outset"
							header={
								<Text type="supporting" weight="semibold">
									{t(`groups.${group}`)}
								</Text>
							}
						>
							{sections.map((section) => (
								<ListItem
									key={section.id}
									href={section.to}
									label={t(`sections.${section.id}`)}
									description={
										isDrillDown ? (
											<Text type="supporting">
												{t(`sectionHints.${section.id}`)}
											</Text>
										) : undefined
									}
									startContent={<Icon icon={section.icon} size="sm" />}
									endContent={
										<HStack gap={3} vAlign="center">
											{section.status ? <section.status /> : null}
											{isDrillDown ? (
												<Icon icon={ChevronRight} size="sm" color="secondary" />
											) : null}
										</HStack>
									}
									isSelected={!isDrillDown && section.id === active?.id}
								/>
							))}
						</List>
					);
				})}
				<Text type="supporting">
					{t("buildVersion", { version: env.VITE_APP_VERSION })}
				</Text>
			</VStack>
		</RouterLinks>
	);
}
