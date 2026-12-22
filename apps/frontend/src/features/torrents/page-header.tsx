import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import {
	SegmentedControl,
	SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { HStack } from "@astryxdesign/core/Stack";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useTranslation } from "react-i18next";

import { GlobalLimitControl } from "./global-limit-control";
import type { TorrentsView } from "./view-preference";

export function PageHeader({
	view,
	onViewChange,
	search,
	onSearchChange,
	onAdd,
	downloadSpeed,
	uploadSpeed,
}: {
	view: TorrentsView;
	onViewChange: (view: TorrentsView) => void;
	search: string;
	onSearchChange: (search: string) => void;
	/** The add button stays disabled until the page provides an add flow. */
	onAdd?: () => void;
	/** Live totals over the current torrent list, bytes/s. */
	downloadSpeed: number;
	uploadSpeed: number;
}) {
	const { t } = useTranslation("transfers");

	return (
		<HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
			<HStack gap={3} vAlign="center" wrap="wrap">
				<Heading level={1}>{t("title")}</Heading>
				<GlobalLimitControl
					downloadSpeed={downloadSpeed}
					uploadSpeed={uploadSpeed}
				/>
			</HStack>
			<HStack gap={3} vAlign="center" wrap="wrap">
				<TextInput
					hasClear
					isLabelHidden
					label={t("searchLabel")}
					onChange={onSearchChange}
					placeholder={t("searchPlaceholder")}
					size="sm"
					startIcon="search"
					value={search}
					width={280}
				/>
				<SegmentedControl
					label={t("view.label")}
					onChange={(value) => onViewChange(value as TorrentsView)}
					size="sm"
					value={view}
				>
					<SegmentedControlItem label={t("view.simple")} value="simple" />
					<SegmentedControlItem label={t("view.detailed")} value="detailed" />
				</SegmentedControl>
				<Button
					isDisabled={!onAdd}
					label={t("add")}
					onClick={onAdd}
					size="sm"
					variant="primary"
				/>
			</HStack>
		</HStack>
	);
}
