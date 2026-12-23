import { HStack } from "@astryxdesign/core/Stack";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { useTranslation } from "react-i18next";

import { TRANSFER_BUCKETS } from "#/shared/lib/transfer-status";

import type { StatusBucket } from "./torrent-filters";

const STATUS_BUCKETS: readonly StatusBucket[] = ["all", ...TRANSFER_BUCKETS];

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
	options: readonly { value: T; label: string }[];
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
					label={option.label}
					// Pressing the active chip again goes back to everything.
					onPressedChange={(isPressed) =>
						onChange(isPressed ? option.value : resetValue)
					}
					size="sm"
				/>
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
}: {
	counts: Record<StatusBucket, number>;
	bucket: StatusBucket;
	onBucketChange: (bucket: StatusBucket) => void;
	isScrollable?: boolean;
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
			}))}
			resetValue="all"
			value={bucket}
		/>
	);
}
