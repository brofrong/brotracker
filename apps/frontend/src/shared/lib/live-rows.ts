/** Rows of a list that keeps receiving results while someone uses it. */
export type LiveRows<T> = {
	items: T[];
	/** Rows added at the end out of order, so that nothing above them moved. */
	freshIds: ReadonlySet<string>;
};

export const NO_ROWS: LiveRows<never> = { items: [], freshIds: new Set() };

/**
 * Bring the list to `next` (already sorted). With `isHeld` every row on screen
 * keeps its place: known rows only get new values, new ones go to the end, and
 * rows missing from `next` stay until the list is put in order.
 */
export function updateRows<T extends { torrentId: string }>(
	current: LiveRows<T>,
	next: T[],
	isHeld: boolean,
): LiveRows<T> {
	if (!isHeld || current.items.length === 0) {
		return { items: next, freshIds: new Set() };
	}

	const nextById = new Map(next.map((item) => [item.torrentId, item]));
	const currentIds = new Set(current.items.map((item) => item.torrentId));
	const added = next.filter((item) => !currentIds.has(item.torrentId));
	const items = [
		...current.items.map((item) => nextById.get(item.torrentId) ?? item),
		...added,
	];

	const isInOrder =
		items.length === next.length &&
		items.every((item, index) => item === next[index]);
	return {
		items,
		freshIds: isInOrder
			? new Set()
			: new Set([...current.freshIds, ...added.map((item) => item.torrentId)]),
	};
}

/** Rows this new are still settling; nobody has started reading them. */
const SETTLING_MS = 3_000;

/**
 * Whether moving rows now could take one from under the user's eyes or pointer:
 * the pointer or focus is in the list, or its rows have been on screen a while.
 */
export function isListInUse(
	list: HTMLElement | null,
	rowsShownForMs: number,
): boolean {
	if (!list) {
		return false;
	}
	if (list.matches(":hover") || list.contains(document.activeElement)) {
		return true;
	}
	const { top, bottom } = list.getBoundingClientRect();
	const isOnScreen = bottom > 0 && top < window.innerHeight;
	return isOnScreen && rowsShownForMs >= SETTLING_MS;
}
