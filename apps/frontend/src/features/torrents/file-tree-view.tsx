import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { IconButton } from "@astryxdesign/core/IconButton";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TreeList, type TreeListItemData } from "@astryxdesign/core/TreeList";
import { Play } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { formatBytes, formatProgress } from "#/shared/lib/format";

import {
	buildTree,
	dirState,
	type FileNode,
	quickSelect,
	type QuickSelectMode,
	toggleDir,
	type TorrentFile,
} from "./file-tree";

const QUICK_MODES = ["video", "noSamples", "all", "none"] as const;

/**
 * A torrent's files as a checkable tree. `runtime` mode adds per-file progress
 * and, for playable files, a play button.
 */
export function FileTreeView({
	files,
	selected,
	onChange,
	mode,
	onPlay,
}: {
	files: readonly TorrentFile[];
	selected: ReadonlySet<number>;
	/** `quickMode` is set when the change came from a quick-filter button. */
	onChange: (selected: Set<number>, quickMode?: QuickSelectMode) => void;
	mode: "add" | "runtime";
	onPlay?: (index: number) => void;
}) {
	const { t } = useTranslation("transfers");
	const { isMobile } = useAppShellMobile();
	const tree = useMemo(() => buildTree(files), [files]);
	/** Left out of the download: the backend refuses to stream these. */
	const excluded = new Set(
		files.filter((file) => file.included === false).map((file) => file.index),
	);

	const toItem = (node: FileNode): TreeListItemData => {
		const state =
			node.kind === "dir"
				? dirState(node, selected)
				: selected.has(node.index)
					? "checked"
					: "unchecked";
		const progress =
			node.kind === "file" && node.length > 0
				? node.progressBytes / node.length
				: 0;
		const hasProgress = mode === "runtime" && node.kind === "file";
		// No room beside the name on a phone: the numbers go under it.
		const phoneLabel = (
			<VStack gap={0.5} width="100%">
				<Text type="body" wordBreak="break-word">
					{node.name}
				</Text>
				<Text hasTabularNumbers type="supporting">
					{hasProgress
						? `${formatProgress(progress)} · ${formatBytes(node.length)}`
						: formatBytes(node.length)}
				</Text>
			</VStack>
		);

		return {
			id: node.kind === "dir" ? `dir:${node.path}` : `file:${node.index}`,
			label: isMobile ? phoneLabel : node.name,
			isExpanded: node.kind === "dir",
			children: node.kind === "dir" ? node.children.map(toItem) : undefined,
			startContent: (
				<CheckboxInput
					isLabelHidden
					label={node.name}
					onChange={() => onChange(toggleDir(node, selected))}
					size="sm"
					value={state === "mixed" ? "indeterminate" : state === "checked"}
				/>
			),
			endContent: (
				<HStack gap={2} vAlign="center">
					{hasProgress && !isMobile ? (
						<HStack className="w-28" gap={2} vAlign="center">
							<ProgressBar
								isLabelHidden
								label={t("files.progress", { name: node.name })}
								max={1}
								value={progress}
							/>
							<Text hasTabularNumbers type="supporting">
								{formatProgress(progress)}
							</Text>
						</HStack>
					) : null}
					{isMobile ? null : (
						<Text color="secondary" hasTabularNumbers type="supporting">
							{formatBytes(node.length)}
						</Text>
					)}
					{mode === "runtime" &&
					onPlay &&
					node.kind === "file" &&
					node.playable &&
					!excluded.has(node.index) ? (
						<IconButton
							icon={<Play />}
							label={t("files.play", { name: node.name })}
							onClick={() => onPlay(node.index)}
							size="sm"
							variant="ghost"
						/>
					) : null}
				</HStack>
			),
		};
	};

	return (
		<VStack gap={2} width="100%">
			<HStack
				gap={isMobile ? 0 : 2}
				isScrollable={isMobile}
				wrap={isMobile ? "nowrap" : "wrap"}
			>
				{QUICK_MODES.map((quickMode) => (
					<Button
						// Scrolls sideways when the row is too narrow, never cut short.
						className="shrink-0"
						key={quickMode}
						label={t(`files.${quickMode}`)}
						onClick={() => onChange(quickSelect(files, quickMode), quickMode)}
						size="sm"
						variant="ghost"
					/>
				))}
			</HStack>
			<TreeList
				aria-label={t("files.label")}
				density="compact"
				items={tree.map(toItem)}
			/>
		</VStack>
	);
}
