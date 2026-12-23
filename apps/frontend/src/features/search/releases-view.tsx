"use client";

import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import {
	subscribeToTorrentSearch,
	type TorrentSearchHit,
} from "#/shared/lib/trpc-subscription";
import {
	type TrackerSearch,
	useTrackerSearch,
} from "#/shared/lib/use-tracker-search";
import { TrackerSearchStatus } from "#/shared/ui/tracker-search-status";

import { ReleaseFilterBar } from "./release-filters";
import { ReleaseRows } from "./release-rows";
import { filterReleases, sortReleases, toRelease } from "./release-view";
import type { ReleaseFilters } from "./search-params";

/** Each cover is a request to a tracker, so rows come in portions. */
const PAGE_SIZE = 40;

/** `any`: without it RuTor looks only among films and series. */
const SEARCH_OPTIONS = {
	category: "any",
	sortType: "seedsCount",
	sortOrder: "descending",
} as const;

/** Releases of every enabled tracker, coming in tracker by tracker. */
export function ReleasesView({
	query,
	filters,
	onFiltersChange,
}: {
	query: string;
	filters: ReleaseFilters;
	onFiltersChange: (filters: ReleaseFilters) => void;
}) {
	const { t } = useTranslation("search");
	const [limit, setLimit] = useState(PAGE_SIZE);
	const { listRef, ...search } = useTrackerSearch<TorrentSearchHit>({
		searchKey: query,
		subscribe: ({ retryFailed }, handlers) =>
			subscribeToTorrentSearch(
				{ search: query, options: SEARCH_OPTIONS, retryFailed },
				handlers,
			),
	});

	const releases = useMemo(() => search.items.map(toRelease), [search.items]);
	const shown = filterReleases(releases, filters);
	const settled = sortReleases(
		shown.filter((release) => !search.freshIds.has(release.torrentId)),
		filters.sort,
	);
	const fresh = shown.filter((release) =>
		search.freshIds.has(release.torrentId),
	);

	return (
		<VStack gap={4} width="100%">
			<TrackerSearchStatus freshCount={fresh.length} search={search} />
			{releases.length === 0 ? (
				<NoReleases phase={search.phase} sources={search.sources} />
			) : (
				<>
					<ReleaseFilterBar
						filters={filters}
						onChange={onFiltersChange}
						releases={releases}
					/>
					{shown.length === 0 ? (
						<EmptyState
							actions={
								<Button
									label={t("filters.reset")}
									onClick={() => onFiltersChange({ sort: filters.sort })}
									variant="secondary"
								/>
							}
							isCompact
							title={t("releases.emptyFiltered")}
						/>
					) : null}
					<VStack gap={4} ref={listRef} width="100%">
						{settled.length > 0 ? (
							<ReleaseRows
								onSortChange={(sort) => onFiltersChange({ ...filters, sort })}
								releases={settled.slice(0, limit)}
								sort={filters.sort}
							/>
						) : null}
						{settled.length > limit ? (
							<Center width="100%">
								<Button
									label={t("releases.showMore", {
										count: Math.min(PAGE_SIZE, settled.length - limit),
									})}
									onClick={() => setLimit(limit + PAGE_SIZE)}
									variant="secondary"
								/>
							</Center>
						) : null}
						{fresh.length > 0 ? (
							<VStack gap={2} width="100%">
								<Heading level={2}>{t("releases.freshHeading")}</Heading>
								<Text type="supporting">{t("releases.freshHint")}</Text>
								<ReleaseRows releases={fresh.slice(0, PAGE_SIZE)} />
							</VStack>
						) : null}
					</VStack>
				</>
			)}
		</VStack>
	);
}

/** Nothing to list: still searching, or why there is nothing. */
function NoReleases({
	phase,
	sources,
}: Pick<TrackerSearch<unknown>, "phase" | "sources">) {
	const { t } = useTranslation("search");

	if (phase === "error") {
		return null;
	}
	if (phase !== "done") {
		return (
			<VStack gap={3} width="100%">
				{Array.from({ length: 6 }, (_, index) => (
					<Skeleton height={84} index={index} key={index} width="100%" />
				))}
			</VStack>
		);
	}
	const reason =
		sources.length === 0
			? "noTrackers"
			: sources.every((source) => source.status === "failed")
				? "allFailed"
				: "empty";
	return (
		<EmptyState
			description={t(`releases.${reason}Description`)}
			title={t(`releases.${reason}Title`)}
		/>
	);
}
