/** 40 hex or 32 base32 characters. */
const INFO_HASH = "(?:[0-9a-f]{40}|[a-z2-7]{32})";
const MAGNET = new RegExp(
	`^magnet:\\?xt=urn:btih:${INFO_HASH}(?:&[^\\r\\n]*)?$`,
	"i",
);
const BARE_HASH = new RegExp(`^${INFO_HASH}$`, "i");

function isEditable(target: EventTarget | null): boolean {
	if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) {
		return false;
	}
	return (
		["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
		target.isContentEditable ||
		// jsdom has no isContentEditable.
		target.closest('[contenteditable]:not([contenteditable="false"])') !== null
	);
}

/** The magnet to add for a page-level paste, or null when the paste is not for us. */
export function magnetFromPaste(
	target: EventTarget | null,
	text: string,
): string | null {
	if (isEditable(target)) return null;
	const value = text.trim();
	if (MAGNET.test(value)) return value;
	if (!BARE_HASH.test(value)) return null;
	const hash = value.length === 40 ? value.toLowerCase() : value;
	return `magnet:?xt=urn:btih:${hash}`;
}

export function torrentFilesFromDataTransfer(dt: {
	files: ArrayLike<File>;
}): File[] {
	return Array.from(dt.files).filter((file) => /\.torrent$/i.test(file.name));
}
