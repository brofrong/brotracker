"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Magnet } from "lucide-react";
import { useTranslation } from "react-i18next";

import { trpc } from "#/shared/lib/trpc";
import { useTitleStatuses } from "#/shared/lib/use-title-statuses";
import { TitleGrid } from "#/shared/ui/title-grid";
import { TmdbAttribution } from "#/shared/ui/tmdb-attribution";

import { rememberTitle } from "./search-history";

/** Films and series from TMDB, with a way on to the trackers. */
export function TitlesView({
	query,
	onSearchReleases,
}: {
	query: string;
	/** Look for the same words among all releases. */
	onSearchReleases: () => void;
}) {
	const { t } = useTranslation("search");
	const { t: tCommon } = useTranslation("common");
	const navigate = useNavigate();
	const statuses = useTitleStatuses();
	const titlesQuery = useInfiniteQuery(
		trpc.title.search.infiniteQueryOptions(
			{ query },
			{
				getNextPageParam: (last) =>
					last.page < last.totalPages ? last.page + 1 : undefined,
				initialCursor: 1,
				refetchOnWindowFocus: false,
			},
		),
	);

	// TMDB may repeat a title on the next page when its ranking shifts.
	const titles = [
		...new Map(
			(titlesQuery.data?.pages ?? [])
				.flatMap((page) => page.items)
				.map((title) => [title.titleId, title]),
		).values(),
	];

	const searchReleases = (variant: "primary" | "secondary") => (
		<Button
			icon={<Icon icon={Magnet} size="sm" />}
			label={t("titles.searchReleases")}
			onClick={onSearchReleases}
			variant={variant}
		/>
	);

	if (titlesQuery.isError && titles.length === 0) {
		return titlesQuery.error.data?.code === "PRECONDITION_FAILED" ? (
			<VStack gap={4} width="100%">
				<Banner
					container="section"
					description={t("titles.tmdbDownDescription")}
					endContent={
						<Button
							label={tCommon("openSettings")}
							onClick={() => void navigate({ to: "/settings/metadata" })}
							variant="secondary"
						/>
					}
					status="warning"
					title={t("titles.tmdbDownTitle")}
				/>
				<HStack>{searchReleases("primary")}</HStack>
			</VStack>
		) : (
			<EmptyState
				actions={
					<HStack gap={2} wrap="wrap">
						<Button
							label={t("retry")}
							onClick={() => void titlesQuery.refetch()}
							variant="secondary"
						/>
						{searchReleases("primary")}
					</HStack>
				}
				description={titlesQuery.error.message}
				title={t("titles.failed")}
			/>
		);
	}

	if (titlesQuery.isSuccess && titles.length === 0) {
		return (
			<EmptyState
				actions={searchReleases("primary")}
				description={t("titles.emptyDescription")}
				headingLevel={2}
				title={t("titles.emptyTitle", { query })}
			/>
		);
	}

	return (
		<VStack gap={4} width="100%">
			<HStack
				gap={3}
				justify="between"
				vAlign="center"
				width="100%"
				wrap="wrap"
			>
				<Text color="secondary">{t("titles.hint")}</Text>
				{searchReleases("secondary")}
			</HStack>
			<TitleGrid
				hasMore={titlesQuery.hasNextPage}
				isLoading={titlesQuery.isPending}
				isLoadingMore={titlesQuery.isFetchingNextPage}
				items={titles}
				onOpen={(title) => rememberTitle(localStorage, title)}
				statuses={statuses}
			/>
			{titlesQuery.hasNextPage && !titlesQuery.isFetchingNextPage ? (
				<Center width="100%">
					<Button
						label={titlesQuery.isFetchNextPageError ? t("retry") : t("more")}
						onClick={() => void titlesQuery.fetchNextPage()}
						variant="secondary"
					/>
				</Center>
			) : null}
			{titles.length > 0 ? <TmdbAttribution compact /> : null}
		</VStack>
	);
}
