import {
	Bot,
	Database,
	FolderDown,
	Hourglass,
	type LucideIcon,
	MonitorPlay,
	Palette,
	Radar,
	UserRound,
} from "lucide-react";
import type { ComponentType } from "react";

import {
	PlexNavStatus,
	TmdbNavStatus,
	TrackersNavStatus,
} from "./settings-nav-status";

/** Order of the groups in the list of sections. A group without sections is not shown. */
export const SETTINGS_GROUPS = [
	"personal",
	"sources",
	"library",
	"system",
] as const;

export type SettingsSection = {
	/** Names the section: `settings.sections.<id>` and `settings.sectionHints.<id>`. */
	id:
		| "profile"
		| "appearance"
		| "trackers"
		| "metadata"
		| "downloads"
		| "watchlist"
		| "plex"
		| "workers";
	group: (typeof SETTINGS_GROUPS)[number];
	to: string;
	icon: LucideIcon;
	/** Live state shown at the end of the row. */
	status?: ComponentType;
};

/** Every settings section. One entry here adds a section to the list on all screens. */
export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
	{
		id: "profile",
		group: "personal",
		to: "/settings/profile",
		icon: UserRound,
	},
	{
		id: "appearance",
		group: "personal",
		to: "/settings/appearance",
		icon: Palette,
	},
	{
		id: "trackers",
		group: "sources",
		to: "/settings/trackers",
		icon: Radar,
		status: TrackersNavStatus,
	},
	{
		id: "metadata",
		group: "sources",
		to: "/settings/metadata",
		icon: Database,
		status: TmdbNavStatus,
	},
	{
		id: "downloads",
		group: "library",
		to: "/settings/downloads",
		icon: FolderDown,
	},
	{
		id: "watchlist",
		group: "library",
		to: "/settings/watchlist",
		icon: Hourglass,
	},
	{
		id: "plex",
		group: "library",
		to: "/settings/plex",
		icon: MonitorPlay,
		status: PlexNavStatus,
	},
	{
		id: "workers",
		group: "system",
		to: "/settings/workers",
		icon: Bot,
	},
];
