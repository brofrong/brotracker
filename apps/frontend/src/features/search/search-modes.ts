import { Clapperboard, type LucideIcon, Magnet } from "lucide-react";

import type { SearchMode } from "./search-params";

export const MODE_ICONS: Record<SearchMode, LucideIcon> = {
	titles: Clapperboard,
	any: Magnet,
};
