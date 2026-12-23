"use client";

import { LinkProvider } from "@astryxdesign/core/Link";
import { Link } from "@tanstack/react-router";
import {
	type ComponentPropsWithoutRef,
	forwardRef,
	type ReactNode,
} from "react";

type AppLinkProps = ComponentPropsWithoutRef<"a">;

/** App paths go through the router (no page reload); anything else is a plain link. */
const AppLink = forwardRef<HTMLAnchorElement, AppLinkProps>(function AppLink(
	{ href, children, ...props },
	ref,
) {
	if (href?.startsWith("/") && !props.target?.startsWith("_blank")) {
		return (
			<Link ref={ref} to={href} {...props}>
				{children}
			</Link>
		);
	}
	return (
		<a ref={ref} href={href} {...props}>
			{children}
		</a>
	);
});

/** Makes `href` on Astryx components below it navigate inside the app. */
export function AppLinks({ children }: { children: ReactNode }) {
	return <LinkProvider component={AppLink}>{children}</LinkProvider>;
}

export const titleHref = (titleId: string) => `/title/${titleId}`;
export const personHref = (personId: number) => `/person/${personId}`;
