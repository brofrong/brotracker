"use client";

import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { FilterChips } from "./filter-chips";
import { DEFAULT_SORT, SORTS, type TorrentSort } from "./torrent-sort";

function Group({ label, children }: { label: string; children: ReactNode }) {
	return (
		<VStack gap={2} width="100%">
			<Text type="label">{label}</Text>
			{children}
		</VStack>
	);
}

/** Order, folder and tracker of the phone's list: what the table keeps in its header. */
export function PhoneFiltersSheet({
	isOpen,
	onOpenChange,
	sort,
	onSortChange,
	filters,
	resultCount,
	onReset,
}: {
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
	sort: TorrentSort;
	onSortChange: (sort: TorrentSort) => void;
	/** Chip rows shared with the detailed view. */
	filters: { label: string; chips: ReactNode }[];
	/** Torrents left in the list with these filters. */
	resultCount: number;
	onReset: () => void;
}) {
	const { t } = useTranslation("transfers");

	return (
		<BottomSheet
			height="hug"
			isOpen={isOpen}
			label={t("phone.filters")}
			onOpenChange={onOpenChange}
		>
			<VStack gap={5} width="100%">
				<Heading level={2}>{t("phone.filters")}</Heading>
				<Group label={t("phone.sortLabel")}>
					<FilterChips
						label={t("phone.sortLabel")}
						onChange={onSortChange}
						options={SORTS.map((value) => ({
							value,
							label: t(`phone.sort.${value}`),
						}))}
						resetValue={DEFAULT_SORT}
						value={sort}
					/>
				</Group>
				{filters.map(({ label, chips }) => (
					<Group key={label} label={label}>
						{chips}
					</Group>
				))}
				<HStack gap={2} width="100%" wrap="nowrap">
					<Button label={t("phone.reset")} onClick={onReset} variant="ghost" />
					<StackItem size="fill">
						<Button
							label={t("phone.show", { count: resultCount })}
							onClick={() => onOpenChange(false)}
							variant="primary"
							width="100%"
						/>
					</StackItem>
				</HStack>
			</VStack>
		</BottomSheet>
	);
}
