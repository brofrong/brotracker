"use client";

import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Selector } from "@astryxdesign/core/Selector";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Switch } from "@astryxdesign/core/Switch";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { useTranslation } from "react-i18next";

import { KIND_ICONS } from "./release-cover";
import { filterChoices, hasFilters, type Release } from "./release-view";
import { RELEASE_SORTS, type ReleaseFilters } from "./search-params";

const ANY = "any";
const BEST = "best";

function find<T extends string>(values: readonly T[], value: string) {
	return values.find((one) => one === value);
}

/**
 * Kind, quality, tracker, "with seeds" and the order. Only choices that find
 * something among `releases` (all of the search, before filtering) are shown.
 */
export function ReleaseFilterBar({
	releases,
	filters,
	onChange,
}: {
	releases: Release[];
	filters: ReleaseFilters;
	onChange: (filters: ReleaseFilters) => void;
}) {
	const { t } = useTranslation("search");
	const { t: tCommon } = useTranslation("common");
	const { kinds, qualities, trackers, hasDead } = filterChoices(releases);

	return (
		<VStack aria-label={t("filters.label")} gap={3} role="group" width="100%">
			{kinds.length > 1 || filters.kind ? (
				<HStack
					// One line that scrolls on a phone; the padding keeps focus rings.
					className="overflow-x-auto md:flex-wrap"
					gap={1}
					padding={0.5}
				>
					{kinds.map(({ value, count }) => (
						<ToggleButton
							className="shrink-0"
							icon={<Icon icon={KIND_ICONS[value]} size="sm" />}
							isPressed={filters.kind === value}
							key={value}
							label={`${t(`kinds.${value}`)} ${count}`}
							onPressedChange={(isPressed) =>
								onChange({ ...filters, kind: isPressed ? value : undefined })
							}
							size="sm"
						/>
					))}
				</HStack>
			) : null}
			<HStack gap={2} vAlign="center" width="100%" wrap="wrap">
				{qualities.length > 1 || filters.quality ? (
					<Selector
						presentation="adaptive"
						isLabelHidden
						label={t("filters.quality")}
						onChange={(value) =>
							onChange({
								...filters,
								quality: find(
									qualities.map((choice) => choice.value),
									value,
								),
							})
						}
						options={[
							{ value: ANY, label: t("filters.anyQuality") },
							...qualities.map(({ value, count }) => ({
								value,
								label: `${value} (${count})`,
							})),
						]}
						size="sm"
						value={filters.quality ?? ANY}
					/>
				) : null}
				{trackers.length > 1 || filters.tracker ? (
					<Selector
						presentation="adaptive"
						isLabelHidden
						label={t("filters.tracker")}
						onChange={(value) =>
							onChange({ ...filters, tracker: find(trackers, value) })
						}
						options={[
							{ value: ANY, label: t("filters.anyTracker") },
							...trackers.map((value) => ({
								value,
								label: tCommon(`trackerSource.${value}`),
							})),
						]}
						size="sm"
						value={filters.tracker ?? ANY}
					/>
				) : null}
				<Selector
					presentation="adaptive"
					isLabelHidden
					label={t("sort.label")}
					onChange={(value) =>
						onChange({ ...filters, sort: find(RELEASE_SORTS, value) })
					}
					options={[BEST, ...RELEASE_SORTS].map((value) => ({
						value,
						label: t(`sort.${value}`),
					}))}
					size="sm"
					value={filters.sort ?? BEST}
				/>
				{hasDead || filters.alive ? (
					<Switch
						label={t("filters.alive")}
						onChange={(isOn) =>
							onChange({ ...filters, alive: isOn || undefined })
						}
						size="sm"
						value={filters.alive ?? false}
					/>
				) : null}
				{hasFilters(filters) ? (
					<Button
						label={t("filters.reset")}
						onClick={() => onChange({ sort: filters.sort })}
						size="sm"
						variant="ghost"
					/>
				) : null}
			</HStack>
		</VStack>
	);
}
