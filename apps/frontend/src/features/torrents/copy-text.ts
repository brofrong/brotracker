/**
 * Copies text that is still being fetched. WebKit only allows a clipboard write
 * started synchronously in the user gesture, so call this before any `await`.
 */
export function copyPendingText(text: Promise<string>): Promise<void> {
	if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
		return text.then((value) => navigator.clipboard.writeText(value));
	}
	return navigator.clipboard.write([
		new ClipboardItem({
			"text/plain": text.then(
				(value) => new Blob([value], { type: "text/plain" }),
			),
		}),
	]);
}
