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

/** While the open menu has nothing ready, how often to look again. */
const NOT_READY_POLL_MS = 5000;

/** Whether any file is, or once downloaded will be, worth watching. */
export function hasWatchCandidates(files: WatchFile[]): boolean {
	return files.some((file) => file.included && file.playable && !file.isSample);
}

/** `data` is the torrent's detail: undefined while loading, null when the torrent is gone. */
export function watchPollInterval(
	isMenuOpen: boolean,
	data: { files: WatchFile[] } | null | undefined,
): number | false {
	return isMenuOpen &&
		data != null &&
		hasWatchCandidates(data.files) &&
		readyPlayableFiles(data.files).length === 0
		? NOT_READY_POLL_MS
		: false;
}
