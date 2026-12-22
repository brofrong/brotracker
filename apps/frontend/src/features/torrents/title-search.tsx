"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { List, ListItem } from "@astryxdesign/core/List";
import { Spinner } from "@astryxdesign/core/Spinner";
import { VStack } from "@astryxdesign/core/Stack";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Thumbnail } from "@astryxdesign/core/Thumbnail";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { trpc } from "#/shared/lib/trpc";
import type { TitleCardData } from "#/shared/ui/title-card";

const SEARCH_DEBOUNCE_MS = 350;

/** Debounced TMDB search with a pickable result list. */
export function TitleSearch({
	initialQuery,
	isDisabled,
	onPick,
}: {
	/** Read on mount only; remount (via `key`) to start a new search. */
	initialQuery: string;
	isDisabled?: boolean;
	onPick: (item: TitleCardData) => void;
}) {
	const { t } = useTranslation("transfers");
	const [input, setInput] = useState(initialQuery);
	const [query, setQuery] = useState(initialQuery);

	useEffect(() => {
		const timer = setTimeout(() => setQuery(input.trim()), SEARCH_DEBOUNCE_MS);
		return () => clearTimeout(timer);
	}, [input]);

	const searchQuery = useQuery(
		trpc.title.search.queryOptions(query ? { query, cursor: 1 } : skipToken),
	);
	const items = searchQuery.data?.items ?? [];

	return (
		<VStack gap={3} width="100%">
			<TextInput
				hasClear
				isLabelHidden
				label={t("link.searchLabel")}
				onChange={setInput}
				placeholder={t("link.searchPlaceholder")}
				startIcon="search"
				value={input}
			/>
			{searchQuery.isFetching && items.length === 0 ? (
				<Spinner label={t("link.loading")} />
			) : null}
			{searchQuery.isError ? (
				<Banner
					container="section"
					description={searchQuery.error.message}
					status="error"
					title={t("link.searchFailed")}
				/>
			) : null}
			{searchQuery.isSuccess && items.length === 0 ? (
				<EmptyState title={t("link.empty")} />
			) : null}
			{items.length > 0 ? (
				<List density="compact" hasDividers>
					{items.map((item) => (
						<ListItem
							description={[
								item.kind === "films" ? t("link.film") : t("link.series"),
								item.year,
							]
								.filter(Boolean)
								.join(" · ")}
							isDisabled={isDisabled}
							key={item.titleId}
							label={item.name}
							onClick={() => onPick(item)}
							startContent={
								<Thumbnail alt={item.name} src={item.poster ?? undefined} />
							}
						/>
					))}
				</List>
			) : null}
		</VStack>
	);
}
