"use client";

import {
	SideNav,
	SideNavCollapseButton,
	SideNavHeading,
	SideNavItem,
	SideNavSection,
} from "@astryxdesign/core/SideNav";
import { HStack } from "@astryxdesign/core/Stack";
import { Link, useRouterState } from "@tanstack/react-router";
import { type ComponentPropsWithoutRef, forwardRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { isInSection, NAV_SECTIONS } from "./nav-sections";

const SIDE_NAV_COLLAPSED_KEY = "side-nav-collapsed";

const brandIcon = (
	<img
		src="/logos/shelf-icon.svg"
		alt=""
		width={20}
		height={20}
		className="size-5 rounded-sm"
	/>
);

function BrandHeading() {
	const { t } = useTranslation("nav");
	return <SideNavHeading heading={t("brand")} icon={brandIcon} />;
}

function readCollapsed(): boolean {
	if (typeof window === "undefined") {
		return false;
	}
	return window.localStorage.getItem(SIDE_NAV_COLLAPSED_KEY) === "true";
}

type SideNavLinkProps = ComponentPropsWithoutRef<"a"> & {
	href?: string;
};

const SideNavLink = forwardRef<HTMLAnchorElement, SideNavLinkProps>(
	function SideNavLink({ href, ...props }, ref) {
		return <Link ref={ref} to={href ?? "/"} {...props} />;
	},
);

function NavItems() {
	const { t } = useTranslation("nav");
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});

	return (
		<SideNavSection title={t("sectionActions")}>
			{NAV_SECTIONS.map((section) => (
				<SideNavItem
					as={SideNavLink}
					href={section.href}
					icon={section.icon}
					isSelected={isInSection(section, pathname)}
					key={section.id}
					label={t(section.id)}
				/>
			))}
		</SideNavSection>
	);
}

export default function Navigation() {
	const [isCollapsed, setIsCollapsed] = useState(readCollapsed);

	return (
		<SideNav
			header={
				<HStack
					gap={1}
					vAlign="center"
					justify={isCollapsed ? "center" : "between"}
					width="100%"
				>
					{!isCollapsed ? <BrandHeading /> : null}
					<SideNavCollapseButton />
				</HStack>
			}
			collapsible={{
				hasButton: false,
				isCollapsed,
				onCollapsedChange: (collapsed) => {
					setIsCollapsed(collapsed);
					window.localStorage.setItem(
						SIDE_NAV_COLLAPSED_KEY,
						String(collapsed),
					);
				},
			}}
		>
			<NavItems />
		</SideNav>
	);
}
