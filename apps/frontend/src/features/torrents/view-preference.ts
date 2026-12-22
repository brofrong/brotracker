export type TorrentsView = "simple" | "detailed";

const STORAGE_KEY = "brotracker.torrents.view";
const DEFAULT_VIEW: TorrentsView = "detailed";

/** The saved Torrents page view; "detailed" when unset, unknown or unreadable. */
export function loadView(
	storage: Pick<Storage, "getItem"> | null,
): TorrentsView {
	try {
		const stored = storage?.getItem(STORAGE_KEY);
		return stored === "simple" || stored === "detailed" ? stored : DEFAULT_VIEW;
	} catch {
		return DEFAULT_VIEW;
	}
}

export function saveView(
	storage: Pick<Storage, "setItem"> | null,
	view: TorrentsView,
): void {
	try {
		storage?.setItem(STORAGE_KEY, view);
	} catch {
		// Private mode or a full quota: the choice just isn't remembered.
	}
}
