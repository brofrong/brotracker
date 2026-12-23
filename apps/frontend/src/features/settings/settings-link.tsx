"use client";

import { LinkProvider } from "@astryxdesign/core/Link";
import { Link } from "@tanstack/react-router";
import {
	type ComponentPropsWithoutRef,
	forwardRef,
	type ReactNode,
} from "react";

const RouterLink = forwardRef<HTMLAnchorElement, ComponentPropsWithoutRef<"a">>(
	function RouterLink({ href, ...props }, ref) {
		return <Link ref={ref} to={href ?? "/settings"} {...props} />;
	},
);

/** Makes `href` of the components inside go through the app router. */
export function RouterLinks({ children }: { children: ReactNode }) {
	return <LinkProvider component={RouterLink}>{children}</LinkProvider>;
}
