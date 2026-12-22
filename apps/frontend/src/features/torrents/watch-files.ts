type WatchFile = {
	path: string[];
	length: number;
	progressBytes: number;
	included: boolean;
	playable: boolean;
	isSample: boolean;
};

/** Fully downloaded videos worth watching, in natural path order. */
export function readyPlayableFiles<T extends WatchFile>(files: T[]): T[] {
	return files
		.filter(
			(file) =>
				file.included &&
				file.progressBytes === file.length &&
				file.playable &&
				!file.isSample,
		)
		.sort((a, b) =>
			a.path
				.join("/")
				.localeCompare(b.path.join("/"), undefined, { numeric: true }),
		);
}
