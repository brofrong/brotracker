"use client";

import { useMediaQuery } from "@astryxdesign/core/hooks";

/**
 * Below this width the list of sections and a section are two separate screens:
 * next to the app menu there is no room for both.
 */
export function useSettingsCompact(): boolean {
	return useMediaQuery("(max-width: 1024px)");
}
