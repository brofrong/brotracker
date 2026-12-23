"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { Section } from "@astryxdesign/core/Section";
import {
	SegmentedControl,
	SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { TitleSuggest } from "#/shared/ui/title-suggest";

import { ReleasesView } from "./releases-view";
import { rememberQuery, rememberTitle } from "./search-history";
import { MODE_ICONS } from "./search-modes";
import {
	modeOf,
	searchFor,
	type SearchMode,
	type SearchParams,
} from "./search-params";
import { SearchStart } from "./search-start";
import { TitlesView } from "./titles-view";

export function SearchPage({ params }: { params: SearchParams }) {
	const navigate = useNavigate({ from: "/search" });
	const { t } = useTranslation("search");
	const { t: tCommon } = useTranslation("common");
	const { isMobile } = useAppShellMobile();

	const mode = modeOf(params);
	const query = params.search?.trim() ?? "";
	const [text, setText] = useState(query);
	useEffect(() => setText(query), [query]);

	useEffect(() => {
		if (query) {
			rememberQuery(localStorage, { query, mode });
		}
	}, [mode, query]);

	/** A new history entry, so Back returns to the search before. */
	const search = (nextMode: SearchMode, nextQuery: string) =>
		void navigate({ search: searchFor(nextMode, nextQuery) });

	const changeText = (next: string) => {
		setText(next);
		if (!next.trim() && query) {
			void navigate({ search: searchFor(mode, ""), replace: true });
		}
	};

	return (
		<Section padding={4} variant="transparent">
			<VStack gap={6} width="100%">
				<VStack gap={3} width="100%">
					<HStack
						gap={3}
						justify="between"
						vAlign="center"
						width="100%"
						wrap="wrap"
					>
						<Heading level={1}>{t("title")}</Heading>
						<SegmentedControl
							label={t("modeLabel")}
							layout={isMobile ? "fill" : "hug"}
							// What is typed goes along, submitted or not.
							onChange={(value) =>
								search(value === "any" ? "any" : "titles", text)
							}
							value={mode}
						>
							{(["titles", "any"] as const).map((value) => (
								<SegmentedControlItem
									// On a phone the icon would cut the label short.
									icon={
										isMobile ? undefined : (
											<Icon icon={MODE_ICONS[value]} size="sm" />
										)
									}
									key={value}
									label={t(`modes.${value}`)}
									value={value}
								/>
							))}
						</SegmentedControl>
					</HStack>
					<HStack gap={2} width="100%">
						<StackItem className="min-w-0" size="fill">
							{mode === "titles" ? (
								<TitleSuggest
									label={t("placeholder.titles")}
									onChange={changeText}
									onSelect={(title) => {
										rememberTitle(localStorage, title);
										void navigate({
											to: "/title/$id",
											params: { id: title.titleId },
										});
									}}
									onSubmit={(next) => search(mode, next)}
									placeholder={t("placeholder.titles")}
									size="lg"
									value={text}
								/>
							) : (
								<TextInput
									autoComplete="off"
									enterKeyHint="search"
									hasClear
									hasSpellCheck={false}
									isLabelHidden
									label={t("placeholder.any")}
									onChange={changeText}
									onKeyDown={(event) => {
										if (
											event.key === "Enter" &&
											!event.nativeEvent.isComposing &&
											text.trim()
										) {
											search(mode, text);
										}
									}}
									placeholder={t("placeholder.any")}
									size="lg"
									startIcon="search"
									value={text}
									width="100%"
								/>
							)}
						</StackItem>
						<Button
							isDisabled={!text.trim()}
							label={tCommon("find")}
							onClick={() => search(mode, text)}
							size="lg"
							variant="primary"
						/>
					</HStack>
					<Text color="secondary" type="supporting">
						{t(`modeHint.${mode}`)}
					</Text>
				</VStack>

				{!query ? (
					<SearchStart mode={mode} onSearch={search} />
				) : mode === "titles" ? (
					<TitlesView
						key={query}
						onSearchReleases={() => search("any", query)}
						query={query}
					/>
				) : (
					<ReleasesView
						filters={params}
						key={query}
						onFiltersChange={(filters) =>
							void navigate({
								search: { ...searchFor("any", query), ...filters },
								replace: true,
							})
						}
						query={query}
					/>
				)}
			</VStack>
		</Section>
	);
}
