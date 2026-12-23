"use client";

import { Button } from "@astryxdesign/core/Button";
import { Carousel } from "@astryxdesign/core/Carousel";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { trpc } from "#/shared/lib/trpc";
import { useTitleStatuses } from "#/shared/lib/use-title-statuses";
import { TitleCard } from "#/shared/ui/title-card";
import { TitleGrid } from "#/shared/ui/title-grid";
import { TmdbAttribution } from "#/shared/ui/tmdb-attribution";

import { ReleaseRows } from "./release-rows";
import { toRelease } from "./release-view";
import {
	forgetQueries,
	forgetQuery,
	loadQueries,
	loadTitles,
	rememberTitle,
} from "./search-history";
import { MODE_ICONS } from "./search-modes";
import type { SearchMode } from "./search-params";

const RECENT_RELEASES = 20;

/** The page before a search: pick up where the user left off, or an idea. */
export function SearchStart({
	mode,
	onSearch,
}: {
	mode: SearchMode;
	onSearch: (mode: SearchMode, query: string) => void;
}) {
	return (
		<VStack gap={6} width="100%">
			<RecentQueries onSearch={onSearch} />
			{mode === "any" ? (
				<RecentReleases />
			) : (
				<>
					<OpenedTitles />
					<PopularTitles />
				</>
			)}
		</VStack>
	);
}

function RecentQueries({
	onSearch,
}: {
	onSearch: (mode: SearchMode, query: string) => void;
}) {
	const { t } = useTranslation("search");
	const [queries, setQueries] = useState(() => loadQueries(localStorage));

	if (queries.length === 0) {
		return null;
	}
	return (
		<VStack gap={2} width="100%">
			<HStack gap={2} vAlign="center">
				<Heading level={2}>{t("start.queries")}</Heading>
				<Button
					label={t("start.clear")}
					onClick={() => {
						forgetQueries(localStorage);
						setQueries([]);
					}}
					size="sm"
					variant="ghost"
				/>
			</HStack>
			<HStack gap={2} wrap="wrap">
				{queries.map((one) => (
					<Token
						description={t(`modes.${one.mode}`)}
						icon={<Icon icon={MODE_ICONS[one.mode]} size="sm" />}
						key={`${one.mode}:${one.query}`}
						label={one.query}
						onClick={() => onSearch(one.mode, one.query)}
						onRemove={() => {
							forgetQuery(localStorage, one);
							setQueries(loadQueries(localStorage));
						}}
						size="lg"
					/>
				))}
			</HStack>
		</VStack>
	);
}

function OpenedTitles() {
	const { t } = useTranslation("search");
	const [titles] = useState(() => loadTitles(localStorage));
	const statuses = useTitleStatuses();

	if (titles.length === 0) {
		return null;
	}
	return (
		<VStack gap={3} width="100%">
			<Heading level={2}>{t("start.opened")}</Heading>
			<Carousel gap={3} hasSnap label={t("start.opened")}>
				{titles.map((title) => (
					<TitleCard
						item={title}
						key={title.titleId}
						status={statuses[title.titleId]}
					/>
				))}
			</Carousel>
		</VStack>
	);
}

function PopularTitles() {
	const { t } = useTranslation("search");
	const { data, isPending } = useQuery({
		...trpc.title.discover.queryOptions({}),
		refetchOnWindowFocus: false,
	});
	const statuses = useTitleStatuses();

	// Without TMDB there is nothing to suggest; the search itself says why.
	if (!isPending && !data?.items.length) {
		return null;
	}
	return (
		<VStack gap={3} width="100%">
			<Heading level={2}>{t("start.popular")}</Heading>
			<TitleGrid
				hasMore
				isLoading={isPending}
				items={data?.items ?? []}
				onOpen={(title) => rememberTitle(localStorage, title)}
				statuses={statuses}
			/>
			{data ? <TmdbAttribution compact /> : null}
		</VStack>
	);
}

function RecentReleases() {
	const { t } = useTranslation("search");
	const { data, isPending } = useQuery({
		...trpc.torrent.recent.queryOptions({ limit: RECENT_RELEASES }),
		refetchOnWindowFocus: false,
	});
	const releases = useMemo(
		() => (data?.results ?? []).map(toRelease),
		[data?.results],
	);

	if (isPending) {
		return (
			<VStack gap={3} width="100%">
				{Array.from({ length: 6 }, (_, index) => (
					<Skeleton height={84} index={index} key={index} width="100%" />
				))}
			</VStack>
		);
	}
	if (releases.length === 0) {
		return (
			<EmptyState
				description={t("start.anyDescription")}
				headingLevel={2}
				icon={<Icon icon={MODE_ICONS.any} size="lg" />}
				title={t("start.anyTitle")}
			/>
		);
	}
	return (
		<VStack gap={3} width="100%">
			<VStack gap={1}>
				<Heading level={2}>{t("start.releases")}</Heading>
				<Text color="secondary" type="supporting">
					{t("start.releasesHint")}
				</Text>
			</VStack>
			<ReleaseRows releases={releases} />
		</VStack>
	);
}
