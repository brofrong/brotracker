/** The file selection being edited in the side panel. */
type StagedSelection = {
	/** What the engine reported as included when last seen. */
	base: ReadonlySet<number>;
	selected: ReadonlySet<number>;
};

function sameSet(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
	return a.size === b.size && [...a].every((item) => b.has(item));
}

export function initialSelection(included: readonly number[]): StagedSelection {
	const base = new Set(included);
	return { base, selected: base };
}

/**
 * Takes in a new included set from the engine. Unapplied edits are kept;
 * without them the selection follows the engine. Returns `state` itself when
 * nothing changed.
 */
export function reconcileSelection(
	state: StagedSelection,
	included: readonly number[],
): StagedSelection {
	const base = new Set(included);
	if (sameSet(base, state.base)) return state;
	const isEdited = !sameSet(state.selected, state.base);
	return { base, selected: isEdited ? state.selected : base };
}

export function canApplySelection({
	base,
	selected,
}: StagedSelection): boolean {
	return selected.size > 0 && !sameSet(base, selected);
}

export function formatRatio(uploaded: number, total: number): string {
	return total > 0 ? (uploaded / total).toFixed(2) : "—";
}

/** A tracker's announce URL without its query, which can carry a personal passkey. */
export function maskTrackerUrl(url: string): string {
	return url.replace(/\?.*$/s, "?…");
}
