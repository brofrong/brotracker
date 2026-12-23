import {
	ChartLine,
	Download,
	Film,
	Home,
	Hourglass,
	type LucideIcon,
	Search,
	Settings,
} from "lucide-react";

export type NavSection = {
	/** Also the key of the label in the `nav` namespace. */
	id:
		| "home"
		| "films"
		| "watchlist"
		| "search"
		| "torrents"
		| "stats"
		| "settings";
	href: string;
	icon: LucideIcon;
};

/** Every section, in sidebar order. */
export const NAV_SECTIONS: readonly NavSection[] = [
	{ id: "home", href: "/", icon: Home },
	{ id: "films", href: "/title", icon: Film },
	{ id: "watchlist", href: "/watchlist", icon: Hourglass },
	{ id: "search", href: "/search", icon: Search },
	{ id: "torrents", href: "/torrents", icon: Download },
	{ id: "stats", href: "/stats", icon: ChartLine },
	{ id: "settings", href: "/settings", icon: Settings },
];

/** Sections with their own tab in the phone's bottom bar; «More» lists the rest. */
const BAR_IDS: readonly NavSection["id"][] = [
	"home",
	"films",
	"search",
	"torrents",
];

export const BAR_SECTIONS = NAV_SECTIONS.filter(({ id }) =>
	BAR_IDS.includes(id),
);
export const MORE_SECTIONS = NAV_SECTIONS.filter(
	({ id }) => !BAR_IDS.includes(id),
);

/** Whether the page belongs to the section: its root or anything below it. */
export function isInSection(
	{ href }: Pick<NavSection, "href">,
	pathname: string,
): boolean {
	return pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
}
