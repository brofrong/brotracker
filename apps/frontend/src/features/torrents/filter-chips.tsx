import { HStack } from "@astryxdesign/core/Stack";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { useTranslation } from "react-i18next";

import { TRANSFER_BUCKETS } from "#/shared/lib/transfer-status";

import type { StatusBucket } from "./torrent-filters";

const STATUS_BUCKETS: readonly StatusBucket[] = ["all", ...TRANSFER_BUCKETS];

/** A wrapping row of single-choice filter chips. */
export function FilterChips<T extends string>({
	label,
	options,
	value,
	resetValue,
	onChange,
}: {
	/** Accessible name of the group. */
	label: string;
	options: readonly { value: T; label: string }[];
	value: T;
	/** The "everything" option. */
	resetValue: T;
	onChange: (value: T) => void;
}) {
	return (
		<HStack aria-label={label} gap={2} role="group" wrap="wrap">
			{options.map((option) => (
				<ToggleButton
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
}: {
	counts: Record<StatusBucket, number>;
	bucket: StatusBucket;
	onBucketChange: (bucket: StatusBucket) => void;
}) {
	const { t } = useTranslation("transfers");

	return (
		<FilterChips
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
