"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import {
	SegmentedControl,
	SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import type { LibraryEntry } from "#/shared/lib/title-library";
import { titleHref } from "#/shared/ui/app-links";
import { LibraryBadge } from "#/shared/ui/library-badge";
import { MediaTile } from "#/shared/ui/media-tile";

import {
	type Credit,
	DEFAULT_FILTERS,
	FILMOGRAPHY_KINDS,
	FILMOGRAPHY_ROLES,
	FILMOGRAPHY_SORTS,
	type FilmographyFilters,
	filmographyStats,
	filterFilmography,
} from "./filmography";

const PAGE_SIZE = 36;

function oneOf<T extends string>(values: readonly T[], value: string | null) {
	return values.find((known) => known === value);
}

export function PersonFilmography({
	credits,
	filters,
	library,
	onFiltersChange,
}: {
	credits: Credit[];
	filters: FilmographyFilters;
	library: Record<string, LibraryEntry>;
	onFiltersChange: (filters: FilmographyFilters) => void;
}) {
	const { t } = useTranslation("person");
	const { bcp47 } = useLocale();
	const { isMobile } = useAppShellMobile();
	const [limit, setLimit] = useState(PAGE_SIZE);

	const isInLibrary = (titleId: string) => library[titleId] !== undefined;
	const stats = filmographyStats(credits, isInLibrary);
	const shown = filterFilmography(credits, filters, isInLibrary);
	const hiddenCount = shown.length - limit;

	const change = (next: Partial<FilmographyFilters>) => {
		setLimit(PAGE_SIZE);
		onFiltersChange({ ...filters, ...next });
	};

	const noteOf = (credit: Credit) =>
		[
			credit.character,
			...new Set(
				credit.jobs.map((job) => t(`jobs.${job}`, { defaultValue: job })),
			),
		]
			.filter(Boolean)
			.join(" · ");

	return (
		<VStack gap={4} width="100%">
			<HStack gap={2} vAlign="end">
				<Heading level={2}>{t("filmographyHeading")}</Heading>
				<Text hasTabularNumbers type="supporting">
					{shown.length}
				</Text>
			</HStack>

			<HStack gap={3} vAlign="center" wrap="wrap">
				<SegmentedControl
					label={t("filters.kind")}
					onChange={(value) =>
						change({ kind: oneOf(FILMOGRAPHY_KINDS, value) })
					}
					value={filters.kind}
				>
					{FILMOGRAPHY_KINDS.map((kind) => (
						<SegmentedControlItem
							key={kind}
							label={t(`filters.kinds.${kind}`)}
							value={kind}
						/>
					))}
				</SegmentedControl>
				<Selector
					presentation="adaptive"
					isLabelHidden
					label={t("filters.sort")}
					onChange={(value) =>
						change({ sort: oneOf(FILMOGRAPHY_SORTS, value) })
					}
					options={FILMOGRAPHY_SORTS.map((sort) => ({
						value: sort,
						label: t(`filters.sorts.${sort}`),
					}))}
					value={filters.sort}
					width={isMobile ? "100%" : 220}
				/>
				{stats.hasBothRoles ? (
					<Selector
						presentation="adaptive"
						isLabelHidden
						label={t("filters.role")}
						onChange={(value) =>
							change({ role: oneOf(FILMOGRAPHY_ROLES, value) })
						}
						options={FILMOGRAPHY_ROLES.map((role) => ({
							value: role,
							label: t(`filters.roles.${role}`),
						}))}
						value={filters.role}
						width={isMobile ? "100%" : 160}
					/>
				) : null}
				{stats.library > 0 || filters.library ? (
					<Switch
						label={t("filters.library")}
						onChange={(value) => change({ library: value })}
						value={filters.library}
					/>
				) : null}
				{stats.guests > 0 ? (
					<Switch
						label={t("filters.guests", { count: stats.guests })}
						onChange={(value) => change({ guests: value })}
						value={filters.guests}
					/>
				) : null}
			</HStack>

			{shown.length === 0 ? (
				<EmptyState
					actions={
						<Button
							label={t("filters.reset")}
							onClick={() => change(DEFAULT_FILTERS)}
							variant="secondary"
						/>
					}
					description={t("filters.emptyDescription")}
					title={t("filters.emptyTitle")}
				/>
			) : (
				<Grid columns={{ minWidth: 148 }} gap={3}>
					{shown.slice(0, limit).map((credit) => {
						const held = library[credit.titleId];
						return (
							<MediaTile
								key={credit.titleId}
								badge={held ? <LibraryBadge status={held.status} /> : null}
								href={titleHref(credit.titleId)}
								image={credit.poster}
								kind={credit.kind}
								meta={[
									credit.year,
									credit.rating !== null
										? `★ ${credit.rating.toLocaleString(bcp47, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`
										: null,
								]
									.filter((part) => part !== null)
									.join(" · ")}
								name={credit.name}
								note={noteOf(credit)}
							/>
						);
					})}
				</Grid>
			)}

			{hiddenCount > 0 ? (
				<HStack hAlign="center">
					<Button
						label={t("filters.showMore", {
							count: Math.min(PAGE_SIZE, hiddenCount),
						})}
						onClick={() => setLimit((current) => current + PAGE_SIZE)}
						variant="secondary"
					/>
				</HStack>
			) : null}
		</VStack>
	);
}
