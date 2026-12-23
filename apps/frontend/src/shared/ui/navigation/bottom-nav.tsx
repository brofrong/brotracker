"use client";

import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronRight, Ellipsis, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { AppLinks } from "#/shared/ui/app-links";

import { BAR_SECTIONS, isInSection, MORE_SECTIONS } from "./nav-sections";

const TAB_CLASS =
	"flex min-h-14 min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg";

function TabContent({
	icon,
	label,
	isSelected,
}: {
	icon: LucideIcon;
	label: string;
	isSelected: boolean;
}) {
	return (
		<>
			<HStack
				className={`rounded-full px-4 py-1 transition-colors ${
					isSelected ? "bg-accent-muted" : ""
				}`}
			>
				<Icon color={isSelected ? "accent" : "secondary"} icon={icon} />
			</HStack>
			<Text
				color={isSelected ? "accent" : "secondary"}
				maxLines={1}
				type="supporting"
				weight={isSelected ? "semibold" : "medium"}
			>
				{label}
			</Text>
		</>
	);
}

/**
 * The phone's main navigation. It takes its own row under the page instead of
 * floating over it, so a page's pinned footer and the last row of a list are
 * never covered, and nothing has to be blurred while the page scrolls.
 */
export function BottomNav() {
	const { t } = useTranslation("nav");
	const [isMoreOpen, setIsMoreOpen] = useState(false);
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});

	return (
		<>
			<HStack
				aria-label={t("ariaLabel")}
				className="app-bottom-nav border-t border-border px-1 md:hidden"
				role="navigation"
				wrap="nowrap"
			>
				{BAR_SECTIONS.map((section) => {
					const isSelected = isInSection(section, pathname);
					return (
						<Link
							aria-current={isSelected ? "page" : undefined}
							className={TAB_CLASS}
							key={section.id}
							to={section.href}
						>
							<TabContent
								icon={section.icon}
								isSelected={isSelected}
								label={t(section.id)}
							/>
						</Link>
					);
				})}
				<button
					aria-expanded={isMoreOpen}
					aria-haspopup="dialog"
					className={TAB_CLASS}
					onClick={() => setIsMoreOpen(true)}
					type="button"
				>
					<TabContent
						icon={Ellipsis}
						isSelected={MORE_SECTIONS.some((section) =>
							isInSection(section, pathname),
						)}
						label={t("more")}
					/>
				</button>
			</HStack>
			<BottomSheet
				height="hug"
				isOpen={isMoreOpen}
				label={t("more")}
				onOpenChange={setIsMoreOpen}
				padding={2}
			>
				<AppLinks>
					{/* A ListItem with `href` has no click handler of its own. */}
					<VStack onClick={() => setIsMoreOpen(false)} width="100%">
						<List density="spacious">
							{MORE_SECTIONS.map((section) => (
								<ListItem
									endContent={
										<Icon color="secondary" icon={ChevronRight} size="sm" />
									}
									href={section.href}
									isSelected={isInSection(section, pathname)}
									key={section.id}
									label={t(section.id)}
									startContent={<Icon icon={section.icon} />}
								/>
							))}
						</List>
					</VStack>
				</AppLinks>
			</BottomSheet>
		</>
	);
}
