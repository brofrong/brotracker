"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Section } from "@astryxdesign/core/Section";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { skipToken, useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { trpc } from "#/shared/lib/trpc";
import { useTitleStatuses } from "#/shared/lib/use-title-statuses";
import {
	TitleCard,
	type TitleCardData,
	TitleCardSkeleton,
} from "#/shared/ui/title-card";
import { TitleSuggest } from "#/shared/ui/title-suggest";
import { TmdbAttribution } from "#/shared/ui/tmdb-attribution";

import { BrowseFilterBar } from "./browse-filter-bar";
import {
	type BrowseFilters,
	discoverInput,
	hasActiveFilters,
	searchInput,
	withQuery,
} from "./browse-filters";

const GRID_COLUMNS = { minWidth: 150, max: 8 };
const FIRST_LOAD_SKELETONS = 16;
const NEXT_PAGE_SKELETONS = 8;

function getNextPageParam(last: { page: number; totalPages: number }) {
	return last.page < last.totalPages ? last.page + 1 : undefined;
}

/** TMDB may repeat a title on the next page when its ranking shifts. */
function uniqueTitles(pages: { items: TitleCardData[] }[]): TitleCardData[] {
	const byId = new Map<string, TitleCardData>();
	for (const item of pages.flatMap((page) => page.items)) {
		if (!byId.has(item.titleId)) {
			byId.set(item.titleId, item);
		}
	}
	return [...byId.values()];
}

function skeletons(count: number) {
	return Array.from({ length: count }, (_, index) => (
		<TitleCardSkeleton index={index} key={index} width="fill" />
	));
}

export function TitleBrowsePage({ filters }: { filters: BrowseFilters }) {
	const navigate = useNavigate({ from: "/title/" });
	const { t } = useTranslation("title");
	const { t: tCommon } = useTranslation("common");
	const statuses = useTitleStatuses();

	const urlQuery = filters.q ?? "";
	const [text, setText] = useState(urlQuery);
	useEffect(() => setText(urlQuery), [urlQuery]);

	const search = searchInput(filters);
	const searchQuery = useInfiniteQuery(
		trpc.title.search.infiniteQueryOptions(search ?? skipToken, {
			getNextPageParam,
			initialCursor: 1,
		}),
	);
	const discoverQuery = useInfiniteQuery(
		trpc.title.discover.infiniteQueryOptions(
			search ? skipToken : discoverInput(filters),
			{ getNextPageParam, initialCursor: 1 },
		),
	);
	const active = search ? searchQuery : discoverQuery;
	const {
		fetchNextPage,
		hasNextPage,
		isFetchingNextPage,
		isFetchNextPageError,
	} = active;

	const items = useMemo(
		() => uniqueTitles(active.data?.pages ?? []),
		[active.data?.pages],
	);

	const sentinelRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const node = sentinelRef.current;
		if (!node || !hasNextPage || isFetchingNextPage || isFetchNextPageError) {
			return;
		}

		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					void fetchNextPage();
				}
			},
			{ rootMargin: "600px" },
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, [fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError]);

	const applyFilters = (next: BrowseFilters) =>
		void navigate({ search: next, replace: true });

	/** A new history entry, so Back returns to what was browsed before. */
	const submitQuery = (query: string) =>
		void navigate({ search: withQuery(filters, query) });

	const changeText = (next: string) => {
		setText(next);
		if (!next.trim() && filters.q) {
			applyFilters(withQuery(filters, ""));
		}
	};

	const isEmpty = active.isSuccess && items.length === 0 && !hasNextPage;
	const showError = active.isError && items.length === 0;
	const isTmdbUnavailable =
		showError && active.error.data?.code === "PRECONDITION_FAILED";
	const isFiltered = hasActiveFilters(filters);

	const heading = search
		? t("browse.searchResults")
		: filters.sort || filters.genre || filters.year
			? t(`browse.sorts.${filters.sort ?? "popular"}`)
			: t("browse.trendingToday");

	return (
		<Section padding={4} variant="transparent">
			<VStack gap={4} width="100%">
				<VStack gap={1} width="100%">
					<Heading level={1}>{t("browse.heading")}</Heading>
					<Text type="supporting">{t("browse.subtitle")}</Text>
				</VStack>
				<HStack gap={2} width="100%">
					<StackItem className="min-w-0" size="fill">
						<TitleSuggest
							onChange={changeText}
							onSelect={(item) =>
								void navigate({
									to: "/title/$id",
									params: { id: item.titleId },
								})
							}
							onSubmit={submitQuery}
							placeholder={t("browse.searchPlaceholder")}
							value={text}
						/>
					</StackItem>
					<Button
						isDisabled={!text.trim()}
						label={tCommon("find")}
						onClick={() => submitQuery(text)}
						variant="primary"
					/>
				</HStack>
				<BrowseFilterBar filters={filters} onChange={applyFilters} />

				{isTmdbUnavailable ? (
					<Banner
						container="section"
						description={t("browse.tmdbUnavailableDescription")}
						endContent={
							<Button
								label={tCommon("openSettings")}
								onClick={() =>
									void navigate({
										to: "/settings",
										search: { section: "tmdb" },
									})
								}
								variant="secondary"
							/>
						}
						status="warning"
						title={t("browse.tmdbUnavailableTitle")}
					/>
				) : null}

				{showError && !isTmdbUnavailable ? (
					<EmptyState
						actions={
							<Button
								label={t("browse.retry")}
								onClick={() => void active.refetch()}
								variant="secondary"
							/>
						}
						description={active.error.message}
						title={t("browse.loadFailed")}
					/>
				) : null}

				{isEmpty ? (
					<EmptyState
						actions={
							isFiltered ? (
								<Button
									label={t("browse.reset")}
									onClick={() => applyFilters(search ? { q: filters.q } : {})}
									variant="secondary"
								/>
							) : undefined
						}
						description={
							isFiltered
								? t("browse.emptyFilteredDescription")
								: search
									? t("browse.emptySearchDescription")
									: t("browse.emptyTrendingDescription")
						}
						title={
							isFiltered
								? t("browse.emptyFilteredTitle")
								: search
									? t("browse.emptySearchTitle")
									: t("browse.emptyTrendingTitle")
						}
					/>
				) : null}

				{!showError && !isEmpty ? (
					<VStack gap={4} width="100%">
						<Heading level={2}>{heading}</Heading>
						<Grid
							aria-busy={active.isPending}
							columns={GRID_COLUMNS}
							gap={3}
							width="100%"
						>
							{items.map((item) => (
								<TitleCard
									item={item}
									key={item.titleId}
									status={statuses[item.titleId]}
									width="fill"
								/>
							))}
							{active.isPending ? skeletons(FIRST_LOAD_SKELETONS) : null}
							{isFetchingNextPage ? skeletons(NEXT_PAGE_SKELETONS) : null}
						</Grid>
						{isFetchNextPageError ? (
							<Center width="100%">
								<VStack gap={2} hAlign="center">
									<Text type="supporting">{t("browse.loadMoreFailed")}</Text>
									<Button
										label={t("browse.retry")}
										onClick={() => void fetchNextPage()}
										variant="secondary"
									/>
								</VStack>
							</Center>
						) : hasNextPage ? (
							<VStack height={48} ref={sentinelRef} width="100%" />
						) : null}
						{items.length > 0 ? <TmdbAttribution compact /> : null}
					</VStack>
				) : null}
			</VStack>
		</Section>
	);
}
