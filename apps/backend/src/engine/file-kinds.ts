/** How the files inside a torrent are classified; the UI only ever sees the resulting flags. */

const PLAYABLE_EXTENSION =
	/\.(mkv|mp4|m4v|avi|mov|webm|ts|m2ts|wmv|flv|mpg|mpeg)$/i;
const SAMPLE_COMPONENT = /(^|[\W_])sample([\W_]|$)/i;
const SAMPLE_MAX_BYTES = 500 * 1024 * 1024;

/** A BEP47 padding file: alignment filler that is never shown or selected. */
export function isPadFile(file: {
	components: string[];
	attributes?: unknown;
}): boolean {
	const attributes = file.attributes as
		{ padding?: unknown } | null | undefined;
	return attributes?.padding === true || file.components.includes(".pad");
}

export function isPlayable(path: string[]): boolean {
	return PLAYABLE_EXTENSION.test(path.at(-1) ?? "");
}

export function isSample(path: string[], length: number): boolean {
	return (
		length < SAMPLE_MAX_BYTES &&
		path.some((component) => SAMPLE_COMPONENT.test(component))
	);
}
