"use client";

import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { LayoutHeader } from "@astryxdesign/core/Layout";
import { MoreMenu } from "@astryxdesign/core/MoreMenu";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ListChecks, Pause, Play, Plus, SlidersHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { PauseAction } from "./detailed-view";

/** The Torrents header on a phone: two rows, everything else is a tap away. */
export function PhoneToolbar({
	search,
	onSearchChange,
	filterCount,
	onOpenFilters,
	onSelect,
	onPauseAction,
	onAdd,
}: {
	search: string;
	onSearchChange: (search: string) => void;
	/** How many settings in the filter sheet differ from the default. */
	filterCount: number;
	onOpenFilters: () => void;
	/** Starts picking several torrents. */
	onSelect: () => void;
	onPauseAction: (action: PauseAction, ids: "all") => Promise<void>;
	onAdd: () => void;
}) {
	const { t } = useTranslation("transfers");
	const filtersLabel =
		filterCount > 0
			? t("phone.filtersActive", { count: filterCount })
			: t("phone.filters");

	return (
		<LayoutHeader hasDivider padding={3}>
			<VStack gap={2} width="100%">
				<HStack gap={1} vAlign="center" width="100%" wrap="nowrap">
					<StackItem className="min-w-0" size="fill">
						<Heading level={1}>{t("title")}</Heading>
					</StackItem>
					<MoreMenu
						items={[
							{
								id: "select",
								label: t("phone.select"),
								icon: <Icon icon={ListChecks} size="sm" />,
								onClick: onSelect,
							},
							{ type: "divider" },
							{
								id: "pause-all",
								label: t("pauseAll"),
								icon: <Icon color="warning" icon={Pause} size="sm" />,
								onClick: () => void onPauseAction("pause", "all"),
							},
							{
								id: "resume-all",
								label: t("resumeAll"),
								icon: <Icon color="success" icon={Play} size="sm" />,
								onClick: () => void onPauseAction("resume", "all"),
							},
						]}
						label={t("phone.more")}
						presentation="adaptive"
					/>
					<IconButton
						icon={<Icon color="inherit" icon={Plus} />}
						label={t("addDialog.title")}
						onClick={onAdd}
						variant="primary"
					/>
				</HStack>
				<HStack gap={2} vAlign="center" width="100%" wrap="nowrap">
					<StackItem className="min-w-0" size="fill">
						<TextInput
							hasClear
							isLabelHidden
							label={t("searchLabel")}
							onChange={onSearchChange}
							placeholder={t("searchPlaceholder")}
							startIcon="search"
							value={search}
							width="100%"
						/>
					</StackItem>
					<IconButton
						icon={
							<Icon
								color={filterCount > 0 ? "accent" : "primary"}
								icon={SlidersHorizontal}
							/>
						}
						label={filtersLabel}
						onClick={onOpenFilters}
						variant="secondary"
					/>
				</HStack>
			</VStack>
		</LayoutHeader>
	);
}
