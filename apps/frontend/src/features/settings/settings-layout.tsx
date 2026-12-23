"use client";

import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import {
	Layout,
	LayoutContent,
	LayoutHeader,
	LayoutPanel,
} from "@astryxdesign/core/Layout";
import { VStack } from "@astryxdesign/core/Stack";
import { useRouterState } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { RouterLinks } from "./settings-link";
import { backTarget, findSection } from "./settings-location";
import { SettingsNav } from "./settings-nav";
import { SETTINGS_SECTIONS } from "./settings-sections";
import { useSettingsCompact } from "./use-settings-compact";

/** Structural width of the list of sections. */
const NAV_WIDTH = 264;

/**
 * Full-width settings frame. Wide: list of sections | section. Narrow
 * (`useSettingsCompact`): one of them at a time, with a back bar above a section.
 */
export function SettingsLayout({ children }: { children: ReactNode }) {
	const { t } = useTranslation("settings");
	const isCompact = useSettingsCompact();
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const back = isCompact ? backTarget(SETTINGS_SECTIONS, pathname) : null;
	const backTitle = back?.section
		? t(`sections.${back.section.id}`)
		: t("title");

	return (
		<Layout
			height="fill"
			start={
				isCompact ? undefined : (
					<LayoutPanel
						hasDivider
						label={t("title")}
						padding={4}
						role="navigation"
						width={NAV_WIDTH}
					>
						<VStack gap={5} width="100%">
							<Heading level={2}>{t("title")}</Heading>
							<SettingsNav active={findSection(SETTINGS_SECTIONS, pathname)} />
						</VStack>
					</LayoutPanel>
				)
			}
			header={
				back ? (
					<LayoutHeader hasDivider padding={2}>
						<RouterLinks>
							<Button
								aria-label={t("back", { section: backTitle })}
								href={back.to}
								icon={<ChevronLeft size={16} />}
								label={backTitle}
								variant="ghost"
							/>
						</RouterLinks>
					</LayoutHeader>
				) : undefined
			}
			content={<LayoutContent padding={0}>{children}</LayoutContent>}
		/>
	);
}
