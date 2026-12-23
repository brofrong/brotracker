"use client";

import { Button } from "@astryxdesign/core/Button";
import { Grid } from "@astryxdesign/core/Grid";
import {
	SegmentedControl,
	SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { HStack } from "@astryxdesign/core/Stack";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import {
	type BrowseFilters,
	browseSearchSchema,
	genresFor,
	hasActiveFilters,
	SORTS,
	withKind,
	yearRange,
	yearsFor,
} from "./browse-filters";

const ANY = "any";

/**
 * Kind, genre, year and sort. During a text search only the kind and a single
 * year remain: TMDB can't narrow a search by anything else.
 */
export function BrowseFilterBar({
	filters,
	onChange,
}: {
	filters: BrowseFilters;
	onChange: (next: BrowseFilters) => void;
}) {
	const { t } = useTranslation("title");
	const isTextSearch = Boolean(filters.q);

	/** Goes through the URL schema, so a value is checked in one place. */
	const change = (patch: Record<string, unknown>) =>
		onChange(browseSearchSchema.parse({ ...filters, ...patch }));

	const yearOptions = useMemo(() => {
		const { decades, years } = yearsFor(new Date().getFullYear());
		const yearSection = {
			type: "section" as const,
			title: t("browse.years"),
			options: years.map((year) => ({
				value: String(year),
				label: String(year),
			})),
		};
		const any = { value: ANY, label: t("browse.anyYear") };
		return isTextSearch
			? [any, yearSection]
			: [
					any,
					{
						type: "section" as const,
						title: t("browse.decades"),
						options: decades.map((decade) => ({
							value: decade,
							label: t("browse.decade", { from: yearRange(decade)?.from }),
						})),
					},
					yearSection,
				];
	}, [isTextSearch, t]);

	return (
		<HStack aria-label={t("browse.filters")} gap={3} role="group" wrap="wrap">
			<SegmentedControl
				label={t("browse.kindLabel")}
				onChange={(value) =>
					onChange(
						withKind(
							filters,
							value === "films" || value === "tv" ? value : undefined,
						),
					)
				}
				value={filters.kind ?? ANY}
			>
				<SegmentedControlItem label={t("browse.kindAll")} value={ANY} />
				<SegmentedControlItem label={t("browse.kindFilms")} value="films" />
				<SegmentedControlItem label={t("browse.kindTv")} value="tv" />
			</SegmentedControl>
			<Grid
				className="w-full sm:w-auto sm:flex-1"
				columns={{ minWidth: 150, max: 4 }}
				gap={2}
			>
				{isTextSearch ? null : (
					<Selector
						presentation="adaptive"
						isLabelHidden
						label={t("browse.genreLabel")}
						onChange={(genre) => change({ genre })}
						options={[
							{ value: ANY, label: t("browse.anyGenre") },
							...genresFor(filters.kind).map((genre) => ({
								value: genre,
								label: t(`browse.genres.${genre}`),
							})),
						]}
						value={filters.genre ?? ANY}
						width="100%"
					/>
				)}
				<Selector
					presentation="adaptive"
					hasSearch
					isLabelHidden
					label={t("browse.yearLabel")}
					onChange={(value) =>
						change({ year: /^\d+$/.test(value) ? Number(value) : value })
					}
					options={yearOptions}
					searchPlaceholder={t("browse.yearSearchPlaceholder")}
					value={String(filters.year ?? ANY)}
					width="100%"
				/>
				{isTextSearch ? null : (
					<Selector
						presentation="adaptive"
						isLabelHidden
						label={t("browse.sortLabel")}
						onChange={(sort) =>
							change({ sort: sort === "popular" ? undefined : sort })
						}
						options={SORTS.map((sort) => ({
							value: sort,
							label: t(`browse.sorts.${sort}`),
						}))}
						value={filters.sort ?? "popular"}
						width="100%"
					/>
				)}
				{hasActiveFilters(filters) ? (
					<Button
						label={t("browse.reset")}
						onClick={() => onChange(filters.q ? { q: filters.q } : {})}
						variant="ghost"
					/>
				) : null}
			</Grid>
		</HStack>
	);
}
