import { Icon } from "@astryxdesign/core/Icon";
import { HStack } from "@astryxdesign/core/Stack";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import {
	CircleCheck,
	Download,
	Layers,
	type LucideIcon,
	Pause,
	TriangleAlert,
	Upload,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { TRANSFER_BUCKETS } from "#/shared/lib/transfer-status";

import type { StatusBucket } from "./torrent-filters";

const STATUS_BUCKETS: readonly StatusBucket[] = ["all", ...TRANSFER_BUCKETS];

const STATUS_ICONS: Record<StatusBucket, LucideIcon> = {
	all: Layers,
	downloading: Download,
	ready: CircleCheck,
	seeding: Upload,
	paused: Pause,
	error: TriangleAlert,
};

export type FilterChip<T extends string> = {
	value: T;
	label: string;
	/** Stands in for the label, which moves to the tooltip. */
	icon?: LucideIcon;
	/** Shown next to the icon. */
	count?: number;
};

/** A row of single-choice filter chips. */
export function FilterChips<T extends string>({
	label,
	options,
	value,
	resetValue,
	onChange,
	isScrollable = false,
}: {
	/** Accessible name of the group. */
	label: string;
	options: readonly FilterChip<T>[];
	value: T;
	/** The "everything" option. */
	resetValue: T;
	onChange: (value: T) => void;
	/** One line that scrolls sideways instead of wrapping. */
	isScrollable?: boolean;
}) {
	return (
		<HStack
			aria-label={label}
			// Room for the focus ring, which a scroll container would clip.
			className={isScrollable ? "-m-1 p-1 scrollbar-none" : undefined}
			gap={2}
			isScrollable={isScrollable}
			role="group"
			wrap={isScrollable ? "nowrap" : "wrap"}
		>
			{options.map((option) => (
				<ToggleButton
					className="shrink-0"
					isPressed={value === option.value}
					key={option.value}
					icon={option.icon ? <Icon icon={option.icon} size="sm" /> : undefined}
					isIconOnly={option.icon !== undefined && option.count === undefined}
					label={option.label}
					// Pressing the active chip again goes back to everything.
					onPressedChange={(isPressed) =>
						onChange(isPressed ? option.value : resetValue)
					}
					size="sm"
					tooltip={option.icon ? option.label : undefined}
				>
					{option.icon ? option.count : undefined}
				</ToggleButton>
			))}
		</HStack>
	);
}

/** Status chips with counts, shared by the simple and detailed views. */
export function StatusChips({
	counts,
	bucket,
	onBucketChange,
	isScrollable,
	hasIcons = false,
}: {
	counts: Record<StatusBucket, number>;
	bucket: StatusBucket;
	onBucketChange: (bucket: StatusBucket) => void;
	isScrollable?: boolean;
	/** Icons instead of words; needs a pointer that can hover for the names. */
	hasIcons?: boolean;
}) {
	const { t } = useTranslation("transfers");

	return (
		<FilterChips
			isScrollable={isScrollable}
			label={t("filters.label")}
			onChange={onBucketChange}
			options={STATUS_BUCKETS.map((item) => ({
				value: item,
				label: `${t(`chips.${item}`)} ${counts[item]}`,
				icon: hasIcons ? STATUS_ICONS[item] : undefined,
				count: counts[item],
			}))}
			resetValue="all"
			value={bucket}
		/>
	);
}
