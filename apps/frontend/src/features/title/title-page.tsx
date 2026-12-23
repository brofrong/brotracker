"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Lightbox } from "@astryxdesign/core/Lightbox";
import { Section } from "@astryxdesign/core/Section";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
	countHeldSeasons,
	downloadableSeasons,
} from "#/features/title/held-seasons";
import { TitleRelated } from "#/features/title/related/title-related";
import { TitleCast } from "#/features/title/title-cast";
import { TitleHero } from "#/features/title/title-hero";
import { TitleSeasons } from "#/features/title/title-seasons";
import { TitleSimilar } from "#/features/title/title-similar";
import { TitleTorrentsList } from "#/features/title/title-torrents";
import { canWaitFor } from "#/features/title/wait-state";
import { useTitleLibrary } from "#/shared/lib/title-library";
import { trpc } from "#/shared/lib/trpc";
import { AppLinks } from "#/shared/ui/app-links";
import { TmdbAttribution } from "#/shared/ui/tmdb-attribution";

const RELATED_STALE_MS = 10 * 60_000;

function scrollToBlock(element: HTMLElement | null) {
	const isReduced = window.matchMedia(
		"(prefers-reduced-motion: reduce)",
	).matches;
	element?.scrollIntoView({
		behavior: isReduced ? "auto" : "smooth",
		block: "start",
	});
}

function TitlePageSkeleton() {
	return (
		<Section padding={4} variant="transparent">
			<VStack gap={6} width="100%">
				<Skeleton height={440} width="100%" />
				<HStack gap={3} wrap="nowrap">
					{Array.from({ length: 6 }, (_, index) => (
						<StackItem key={index} size="fill">
							<Skeleton height={220} index={index} width="100%" />
						</StackItem>
					))}
				</HStack>
			</VStack>
		</Section>
	);
}

export function TitlePage({ id }: { id: string }) {
	const { t } = useTranslation("title");
	const [isPosterOpen, setIsPosterOpen] = useState(false);
	const seasonsRef = useRef<HTMLElement>(null);
	const torrentsRef = useRef<HTMLElement>(null);
	const library = useTitleLibrary();
	const { data, isLoading, isError, error } = useQuery({
		...trpc.title.get.queryOptions({ id }),
		refetchOnWindowFocus: false,
	});
	const relatedQuery = useQuery({
		...trpc.title.related.queryOptions({ id }),
		enabled: id.startsWith("tmdb:"),
		staleTime: RELATED_STALE_MS,
		refetchOnWindowFocus: false,
	});

	if (isLoading) {
		return <TitlePageSkeleton />;
	}

	if (isError) {
		return (
			<Section padding={4} variant="transparent">
				<EmptyState
					description={error.message}
					title={t("detail.loadFailed")}
				/>
			</Section>
		);
	}

	if (!data) {
		return null;
	}

	const { meta, metaStatus, facet, ratings, watch } = data;
	const titleName = meta.name ?? t("detail.untitled");
	const seasons = meta.seasonList ?? [];
	const related = relatedQuery.data ?? null;
	const franchise = new Set(
		related?.collection?.parts.map((part) => part.titleId),
	);
	// The franchise has its own place above; here it would crowd out discoveries.
	const similar = meta.similar.filter((item) => !franchise.has(item.titleId));

	return (
		<AppLinks>
			<Section padding={4} variant="transparent">
				<VStack gap={8} width="100%">
					{metaStatus === "degraded" ? (
						<Banner
							container="card"
							description={t("detail.metaDegradedDescription")}
							status="warning"
							title={t("detail.metaDegradedTitle")}
						/>
					) : null}

					<TitleHero
						canWait={canWaitFor({ titleId: id, facet, metaStatus })}
						facet={facet}
						heldSeasons={countHeldSeasons(seasons, library[id])}
						seasons={downloadableSeasons(
							seasons,
							library[id],
							new Date().getFullYear(),
						)}
						libraryStatus={library[id]?.status}
						meta={meta}
						onOpenPoster={() => setIsPosterOpen(true)}
						onOpenTorrents={() => scrollToBlock(torrentsRef.current)}
						ratings={ratings}
						release={data.release ?? null}
						titleId={id}
						titleName={titleName}
						watch={watch}
					/>

					{metaStatus === "empty" ? (
						<Banner
							container="card"
							description={t("detail.metaEmptyDescription")}
							status="info"
							title={t("detail.metaEmptyTitle")}
						/>
					) : null}

					{meta.poster ? (
						<Lightbox
							hasZoom
							isOpen={isPosterOpen}
							media={{ alt: titleName, src: meta.poster }}
							onOpenChange={setIsPosterOpen}
						/>
					) : null}

					{seasons.length > 0 ? (
						<VStack ref={seasonsRef} className="scroll-mt-4" width="100%">
							<TitleSeasons library={library[id]} seasons={seasons} />
						</VStack>
					) : null}

					{meta.cast.length > 0 ? <TitleCast cast={meta.cast} /> : null}

					{metaStatus === "ok" ? (
						<TitleRelated
							key={`related-${id}`}
							center={{
								name: titleName,
								poster: meta.poster,
								year: meta.year,
							}}
							isError={relatedQuery.isError}
							isLoading={relatedQuery.isLoading}
							library={library}
							onOpenSeasons={() => scrollToBlock(seasonsRef.current)}
							onRetry={() => void relatedQuery.refetch()}
							recommendations={meta.similar}
							related={related}
							seasons={seasons}
							titleId={id}
						/>
					) : null}

					{similar.length > 0 ? (
						<TitleSimilar items={similar} library={library} />
					) : null}

					{/* Last on purpose: the list can be hundreds of rows long. */}
					<VStack ref={torrentsRef} className="scroll-mt-4" width="100%">
						<TitleTorrentsList
							key={id}
							facet={facet}
							originalName={meta.originalName}
							seasons={meta.seasons}
							titleId={id}
							titleName={meta.name ?? ""}
							year={meta.year}
						/>
					</VStack>

					{metaStatus === "empty" ? null : <TmdbAttribution compact />}
				</VStack>
			</Section>
		</AppLinks>
	);
}
