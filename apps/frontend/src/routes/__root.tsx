"use client";

import { AppShell } from "@astryxdesign/core/AppShell";
import { VStack } from "@astryxdesign/core/Stack";
import { TanStackDevtools } from "@tanstack/react-devtools";
import { QueryClientProvider } from "@tanstack/react-query";
import {
	createRootRoute,
	HeadContent,
	Scripts,
	useRouterState,
} from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";

import { LocaleProvider } from "#/shared/i18n/locale-provider";
import { accentFlashScript } from "#/shared/lib/accent-storage";
import { env } from "#/shared/lib/env";
import { queryClient } from "#/shared/lib/trpc";
import { AuthGate } from "#/shared/ui/AuthGate";
import { BottomNav } from "#/shared/ui/navigation/bottom-nav";
import Navigation from "#/shared/ui/navigation/navigation";
import { ThemeProvider } from "#/shared/ui/theme-provider";
import { GLASS_SURFACES } from "#/themes/glass/surfaces";

import appCss from "../styles.css?url";
import "#/shared/i18n";

/** Browsers keep a tab icon by its URL for weeks: a new release asks for it anew. */
const iconUrl = (path: string) => `${path}?v=${env.VITE_APP_VERSION}`;

export const Route = createRootRoute({
	head: () => ({
		meta: [
			{
				charSet: "utf-8",
			},
			{
				name: "viewport",
				content: "width=device-width, initial-scale=1, viewport-fit=cover",
			},
			{
				title: "Torrent Manager",
			},
			// The label under the icon: the full name does not fit there.
			{
				name: "apple-mobile-web-app-title",
				content: "Torrents",
			},
			{
				name: "mobile-web-app-capable",
				content: "yes",
			},
			// The browser's own bars. ThemeProvider follows the color mode picked in
			// the app, which can differ from the system's.
			{
				name: "theme-color",
				content: GLASS_SURFACES.light.body,
				media: "(prefers-color-scheme: light)",
			},
			{
				name: "theme-color",
				content: GLASS_SURFACES.dark.body,
				media: "(prefers-color-scheme: dark)",
			},
		],
		links: [
			{
				rel: "stylesheet",
				href: appCss,
			},
			{
				rel: "icon",
				href: iconUrl("/favicon.ico"),
				sizes: "any",
			},
			{
				rel: "icon",
				type: "image/png",
				href: iconUrl("/favicon-32x32.png"),
				sizes: "32x32",
			},
			{
				rel: "apple-touch-icon",
				href: iconUrl("/apple-touch-icon.png"),
			},
			{
				rel: "manifest",
				href: "/manifest.json",
			},
		],
	}),
	shellComponent: RootDocument,
});

const themeFlashScript = `(function(){try{var s=localStorage.getItem("theme");if(s==="light"||s==="dark"){document.documentElement.setAttribute("data-theme",s)}else{document.documentElement.removeAttribute("data-theme")}}catch(e){}})();`;
const localeFlashScript = `(function(){try{var l=localStorage.getItem("locale");document.documentElement.lang=l==="en"?"en-US":"ru-RU"}catch(e){document.documentElement.lang="ru-RU"}})();`;

const NO_DRAWER = { hasToggle: false, content: <></> };

function AppFrame({ children }: { children: React.ReactNode }) {
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});

	if (pathname === "/login") {
		return children;
	}

	return (
		<VStack className="app-frame" gap={0} height="100dvh" width="100%">
			<AppShell
				height="fill"
				contentPadding={0}
				variant="section"
				sideNav={<Navigation />}
				// On a phone BottomNav replaces the sidebar: no top bar, no drawer.
				mobileNav={NO_DRAWER}
			>
				{children}
			</AppShell>
			<BottomNav />
		</VStack>
	);
}

function RootDocument({ children }: { children: React.ReactNode }) {
	return (
		// The theme name is here for the first paint; the root Theme keeps it.
		<html data-astryx-theme="glass" lang="ru-RU" suppressHydrationWarning>
			<head>
				<HeadContent />
				{/* Static inline script (no user input) to avoid a theme flash */}
				<script dangerouslySetInnerHTML={{ __html: themeFlashScript }} />
				{/* Static inline script to paint the stored accent before the first frame */}
				<script dangerouslySetInnerHTML={{ __html: accentFlashScript }} />
				{/* Static inline script (no user input) to set <html lang> before paint */}
				<script dangerouslySetInnerHTML={{ __html: localeFlashScript }} />
			</head>
			<body className="bg-body text-primary antialiased">
				<ThemeProvider>
					<LocaleProvider>
						<QueryClientProvider client={queryClient}>
							<AuthGate>
								<AppFrame>{children}</AppFrame>
							</AuthGate>
						</QueryClientProvider>
					</LocaleProvider>
				</ThemeProvider>
				<TanStackDevtools
					config={{
						position: "middle-right",
					}}
					plugins={[
						{
							name: "Tanstack Router",
							render: <TanStackRouterDevtoolsPanel />,
						},
					]}
				/>
				<Scripts />
			</body>
		</html>
	);
}
