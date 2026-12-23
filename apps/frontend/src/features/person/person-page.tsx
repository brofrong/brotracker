"use client";

import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Section } from "@astryxdesign/core/Section";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useTitleLibrary } from "#/shared/lib/title-library";
import { trpc } from "#/shared/lib/trpc";
import { AppLinks } from "#/shared/ui/app-links";
import { BackButton } from "#/shared/ui/back-button";
import { TmdbAttribution } from "#/shared/ui/tmdb-attribution";

import { type FilmographyFilters, filmographyStats } from "./filmography";
import { PersonFilmography } from "./person-filmography";
import { PersonHero } from "./person-hero";

export function PersonPage({
	id,
	filters,
	onFiltersChange,
}: {
	id: string;
	filters: FilmographyFilters;
	onFiltersChange: (filters: FilmographyFilters) => void;
}) {
	const { t } = useTranslation("person");
	const library = useTitleLibrary();
	const tmdbId = Number(id);
	const isValidId = Number.isInteger(tmdbId) && tmdbId > 0;
	const { data, isError, error } = useQuery({
		...trpc.person.get.queryOptions({ tmdbId }),
		enabled: isValidId,
		refetchOnWindowFocus: false,
	});

	if (isError || !isValidId) {
		return (
			<Section padding={4} variant="transparent">
				<EmptyState description={error?.message} title={t("loadFailed")} />
			</Section>
		);
	}

	if (!data) {
		return (
			<Section padding={4} variant="transparent">
				<VStack gap={6} width="100%">
					<Skeleton height={340} width="100%" />
					<HStack gap={3} wrap="nowrap">
						{Array.from({ length: 6 }, (_, index) => (
							<StackItem key={index} size="fill">
								<Skeleton height={240} index={index} width="100%" />
							</StackItem>
						))}
					</HStack>
				</VStack>
			</Section>
		);
	}

	return (
		<AppLinks>
			<Section padding={4} variant="transparent">
				<VStack gap={6} width="100%">
					<BackButton />
					<PersonHero
						person={data}
						stats={filmographyStats(
							data.credits,
							(titleId) => library[titleId] !== undefined,
						)}
					/>
					{data.credits.length > 0 ? (
						<PersonFilmography
							credits={data.credits}
							filters={filters}
							library={library}
							onFiltersChange={onFiltersChange}
						/>
					) : (
						<EmptyState
							description={t("filmographyEmptyDescription")}
							title={t("filmographyEmptyTitle")}
						/>
					)}
					<TmdbAttribution compact />
				</VStack>
			</Section>
		</AppLinks>
	);
}
