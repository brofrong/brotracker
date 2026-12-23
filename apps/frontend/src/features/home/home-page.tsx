"use client";

import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { Section } from "@astryxdesign/core/Section";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { VStack } from "@astryxdesign/core/Stack";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Clapperboard, CloudOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { trpc } from "#/shared/lib/trpc";
import { useTitleStatuses } from "#/shared/lib/use-title-statuses";
import { TmdbAttribution } from "#/shared/ui/tmdb-attribution";

import { DiscoverRail, type Rail } from "./discover-rail";
import { isTmdbDown } from "./home-view";
import { Spotlight } from "./spotlight";
import { TransferPulse } from "./transfer-pulse";
import { WatchUpdates } from "./watch-updates";

/** The backend caches TMDB for an hour; asking it more often than this gains nothing. */
const DISCOVER_STALE_MS = 10 * 60_000;
const SPOTLIGHT_HEIGHT = 480;

const RAILS: readonly Rail[] = [
	{ id: "trending", feeds: ["trendingDay", "trendingWeek"] },
	{ id: "films", feeds: ["filmsCinema", "filmsDigital"] },
	{ id: "series", feeds: ["seriesNew", "seriesOnAir"] },
	{ id: "soon", feeds: ["filmsSoon", "seriesSoon"], showsDates: true },
];

/** Stands in for the whole TMDB part of the page: no key yet, or TMDB is out of reach. */
function DiscoverNotice({
	reason,
	isRetrying,
	onRetry,
}: {
	reason: "noKey" | "down";
	isRetrying: boolean;
	onRetry: () => void;
}) {
	const navigate = useNavigate();
	const { t } = useTranslation("home");
	const { t: tCommon } = useTranslation("common");
	return (
		<Card padding={6} width="100%">
			<EmptyState
				actions={
					<>
						{reason === "down" ? (
							<Button
								isLoading={isRetrying}
								label={t("retry")}
								onClick={onRetry}
								variant="primary"
							/>
						) : null}
						<Button
							label={tCommon("openSettings")}
							onClick={() => void navigate({ to: "/settings/metadata" })}
							variant={reason === "noKey" ? "primary" : "secondary"}
						/>
					</>
				}
				description={t(`notice.${reason}.description`)}
				headingLevel={2}
				icon={
					<Icon icon={reason === "noKey" ? Clapperboard : CloudOff} size="lg" />
				}
				title={t(`notice.${reason}.title`)}
			/>
		</Card>
	);
}

export function HomePage() {
	const { t } = useTranslation("home");
	const discoverQuery = useQuery({
		...trpc.home.discover.queryOptions(),
		staleTime: DISCOVER_STALE_MS,
	});
	const statuses = useTitleStatuses();
	const retry = () => void discoverQuery.refetch();

	const discover = discoverQuery.data;
	const notice =
		discover?.status === "unavailable"
			? "noKey"
			: discoverQuery.isError ||
				  (discover?.status === "ok" && isTmdbDown(discover))
				? "down"
				: null;
	const lists = discover?.status === "ok" ? discover : undefined;

	return (
		<Section padding={4} variant="transparent">
			<VStack gap={6} width="100%">
				<VisuallyHidden as="h1">{t("title")}</VisuallyHidden>

				{discoverQuery.isLoading ? (
					<Skeleton height={SPOTLIGHT_HEIGHT} />
				) : null}
				{lists && !notice ? (
					<Spotlight items={lists.spotlight} statuses={statuses} />
				) : null}
				{notice ? (
					<DiscoverNotice
						isRetrying={discoverQuery.isFetching}
						onRetry={retry}
						reason={notice}
					/>
				) : null}

				<TransferPulse />

				{notice
					? null
					: RAILS.map((rail) => (
							<DiscoverRail
								feeds={lists?.feeds}
								isRetrying={discoverQuery.isFetching}
								key={rail.id}
								statuses={statuses}
								onRetry={retry}
								rail={rail}
							/>
						))}

				<WatchUpdates />

				{lists && !notice ? <TmdbAttribution compact /> : null}
			</VStack>
		</Section>
	);
}
