/**
 * How many of `count` grid items to show so that no row has holes. While more
 * can be loaded, the started row waits for its other half; a list that fits in
 * less than one row is shown as it is.
 */
export function fullRows(
	count: number,
	columns: number,
	isTrimmed: boolean,
): number {
	if (!isTrimmed || columns < 1 || count < columns) {
		return count;
	}
	return count - (count % columns);
}
