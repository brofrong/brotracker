const SETTINGS_ROOT = "/settings";

function isInside(pathname: string, path: string): boolean {
	return pathname === path || pathname.startsWith(`${path}/`);
}

function trimSlash(pathname: string): string {
	return pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
}

export function findSection<T extends { to: string }>(
	sections: readonly T[],
	pathname: string,
): T | undefined {
	return sections.find((section) => isInside(trimSlash(pathname), section.to));
}

/**
 * Where "back" leads on a narrow screen: from a page inside a section to the
 * section, from a section to the list (`section: null`). `null` on the list.
 */
export function backTarget<T extends { to: string }>(
	sections: readonly T[],
	pathname: string,
): { to: string; section: T | null } | null {
	const path = trimSlash(pathname);
	if (path === SETTINGS_ROOT) {
		return null;
	}
	const section = findSection(sections, path);
	return section && section.to !== path
		? { to: section.to, section }
		: { to: SETTINGS_ROOT, section: null };
}

const LEGACY_SECTIONS: Record<string, string> = {
	account: "/settings/profile",
	profile: "/settings/profile",
	appearance: "/settings/appearance",
	trackers: "/settings/trackers",
	rutracker: "/settings/trackers/rutracker",
	kinozal: "/settings/trackers/kinozal",
	rutor: "/settings/trackers/rutor",
	tmdb: "/settings/metadata",
	metadata: "/settings/metadata",
	downloads: "/settings/downloads",
	watchlist: "/settings/watchlist",
	plex: "/settings/plex",
};

/** Page for an old single-page link (`/settings?section=kinozal`). */
export function legacySectionPath(section: string): string | null {
	return Object.hasOwn(LEGACY_SECTIONS, section)
		? (LEGACY_SECTIONS[section] ?? null)
		: null;
}
