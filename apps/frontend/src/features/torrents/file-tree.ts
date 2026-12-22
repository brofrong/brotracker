/** A torrent file as the backend sends it. `index` is rqbit's own and may have gaps. */
export type TorrentFile = {
	index: number;
	path: string[];
	length: number;
	playable: boolean;
	isSample: boolean;
	progressBytes?: number;
	included?: boolean;
};

export type FileNode =
	| {
			kind: "file";
			index: number;
			name: string;
			length: number;
			playable: boolean;
			isSample: boolean;
			progressBytes: number;
	  }
	| {
			kind: "dir";
			name: string;
			path: string;
			children: FileNode[];
			length: number;
	  };

type DirNode = Extract<FileNode, { kind: "dir" }>;

export type QuickSelectMode = "video" | "noSamples" | "all" | "none";

export function buildTree(files: readonly TorrentFile[]): FileNode[] {
	const roots: FileNode[] = [];
	const dirs = new Map<string, DirNode>();

	for (const file of files) {
		let siblings = roots;
		for (let depth = 1; depth < file.path.length; depth++) {
			const path = file.path.slice(0, depth).join("/");
			let dir = dirs.get(path);
			if (!dir) {
				const name = file.path[depth - 1] ?? "";
				dir = { kind: "dir", name, path, children: [], length: 0 };
				dirs.set(path, dir);
				siblings.push(dir);
			}
			dir.length += file.length;
			siblings = dir.children;
		}
		siblings.push({
			kind: "file",
			index: file.index,
			name: file.path.at(-1) ?? "",
			length: file.length,
			playable: file.playable,
			isSample: file.isSample,
			progressBytes: file.progressBytes ?? 0,
		});
	}

	sortNodes(roots);
	for (const dir of dirs.values()) sortNodes(dir.children);
	return roots;
}

function sortNodes(nodes: FileNode[]): void {
	nodes.sort(
		(a, b) =>
			Number(a.kind === "file") - Number(b.kind === "file") ||
			a.name.localeCompare(b.name, undefined, { numeric: true }),
	);
}

function fileIndices(node: FileNode): number[] {
	return node.kind === "file"
		? [node.index]
		: node.children.flatMap(fileIndices);
}

export function dirState(
	node: FileNode,
	selected: ReadonlySet<number>,
): "checked" | "unchecked" | "mixed" {
	const indices = fileIndices(node);
	const count = indices.filter((index) => selected.has(index)).length;
	if (count === 0) return "unchecked";
	return count === indices.length ? "checked" : "mixed";
}

export function toggleDir(
	node: FileNode,
	selected: ReadonlySet<number>,
): Set<number> {
	const check = dirState(node, selected) !== "checked";
	const next = new Set(selected);
	for (const index of fileIndices(node)) {
		if (check) next.add(index);
		else next.delete(index);
	}
	return next;
}

export function quickSelect(
	files: readonly TorrentFile[],
	mode: QuickSelectMode,
): Set<number> {
	const keep: Record<QuickSelectMode, (file: TorrentFile) => boolean> = {
		video: (file) => file.playable && !file.isSample,
		noSamples: (file) => !file.isSample,
		all: () => true,
		none: () => false,
	};
	return new Set(files.filter(keep[mode]).map((file) => file.index));
}

export function selectedBytes(
	files: readonly TorrentFile[],
	selected: ReadonlySet<number>,
): number {
	return files.reduce(
		(sum, file) => (selected.has(file.index) ? sum + file.length : sum),
		0,
	);
}
