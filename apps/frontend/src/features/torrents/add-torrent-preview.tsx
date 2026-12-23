import { Button } from "@astryxdesign/core/Button";
import { Selector } from "@astryxdesign/core/Selector";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Thumbnail } from "@astryxdesign/core/Thumbnail";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { Token } from "@astryxdesign/core/Token";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { formatBytes } from "#/shared/lib/format";

import { FileTreeView } from "./file-tree-view";
import { guessTitleQuery } from "./guess-title-query";
import { TitleSearch } from "./title-search";
import {
	type AddItem,
	type ResolvedAddItem,
	type useAddItems,
	useFreeSpace,
} from "./use-add-items";

/** Settings and files of one previewed torrent. */
export function AddTorrentPreview({
	entry,
	presets,
	onChange,
	onSubmit,
}: {
	entry: ResolvedAddItem & {
		preview: NonNullable<ResolvedAddItem["preview"]>;
	};
	presets: ReturnType<typeof useAddItems>["presets"];
	onChange: (patch: Partial<AddItem>) => void;
	onSubmit: () => void;
}) {
	const { t } = useTranslation("transfers");
	const { item, preview, title, preset, subfolder, selected } = entry;
	const [isSearching, setIsSearching] = useState(false);
	const freeSpace = useFreeSpace();

	const presetOptions = presets.map((option) => {
		const free = freeSpace.find(
			(space) => space.presetId === option.id,
		)?.freeBytes;
		return {
			value: option.id,
			label:
				free == null
					? option.name
					: t("addDialog.presetOption", {
							name: option.name,
							free: formatBytes(free),
						}),
		};
	});

	return (
		<VStack gap={3} width="100%">
			<VStack gap={1}>
				<HStack gap={2} vAlign="center" wrap="wrap">
					<Text type="label" wordBreak="break-word">
						{preview.name}
					</Text>
					{preview.alreadyAdded ? (
						<Token color="yellow" label={t("addDialog.alreadyAdded")} />
					) : null}
				</HStack>
				<Text color="secondary" type="supporting">
					{t("addDialog.summary", {
						size: formatBytes(preview.totalBytes),
						count: preview.files.length,
					})}
				</Text>
			</VStack>

			<HStack gap={3} vAlign="center" wrap="wrap">
				{title ? (
					<>
						<Thumbnail alt={title.name} src={title.poster ?? undefined} />
						<Text>{[title.name, title.year].filter(Boolean).join(" · ")}</Text>
					</>
				) : (
					<Text color="secondary">
						{item.title === null
							? t("addDialog.withoutTitle")
							: entry.isTitleLoading
								? t("link.loading")
								: t("addDialog.noTitle")}
					</Text>
				)}
				<Button
					label={t("addDialog.otherTitle")}
					onClick={() => setIsSearching((open) => !open)}
					size="sm"
					variant="ghost"
				/>
				{title || entry.isTitleLoading ? (
					<Button
						label={t("addDialog.withoutTitle")}
						onClick={() => {
							onChange({
								title: null,
								clearedKind: title?.kind,
								watch: false,
							});
							setIsSearching(false);
						}}
						size="sm"
						variant="ghost"
					/>
				) : null}
				<ToggleButton
					isDisabled={!title}
					isPressed={item.watch}
					label={t("addDialog.watch")}
					onPressedChange={(watch) => onChange({ watch })}
					size="sm"
				/>
			</HStack>
			{isSearching ? (
				<TitleSearch
					initialQuery={guessTitleQuery(preview.name)}
					onPick={(picked) => {
						onChange({ title: picked });
						setIsSearching(false);
					}}
				/>
			) : null}

			<Selector
				presentation="adaptive"
				label={t("addDialog.preset")}
				onChange={(presetId) => {
					if (presetId) onChange({ presetId });
				}}
				options={presetOptions}
				value={preset?.id}
				width="100%"
			/>
			<TextInput
				label={t("addDialog.subfolder")}
				onChange={(value) => onChange({ subfolder: value })}
				onEnter={onSubmit}
				value={subfolder}
				width="100%"
			/>
			<FileTreeView
				files={preview.files}
				mode="add"
				onChange={(custom, mode) =>
					onChange({ selection: mode ? { mode } : { custom } })
				}
				selected={selected}
			/>
		</VStack>
	);
}
