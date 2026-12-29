"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { Link } from "@astryxdesign/core/Link";
import {
	MetadataList,
	MetadataListItem,
} from "@astryxdesign/core/MetadataList";
import { Section } from "@astryxdesign/core/Section";
import {
	SegmentedControl,
	SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { MediaTheme } from "@astryxdesign/core/theme";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, Star } from "lucide-react";
import { type SVGProps, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AppLocale } from "#/shared/i18n/locale";
import { useLocale } from "#/shared/i18n/locale-provider";
import type { Translate } from "#/shared/i18n/translate";
import { daysUntil } from "#/shared/lib/relative-time";
import type { LibraryStatus } from "#/shared/lib/title-library";
import { trpc } from "#/shared/lib/trpc";
import { personHref } from "#/shared/ui/app-links";
import { BackButton } from "#/shared/ui/back-button";
import { LibraryBadge } from "#/shared/ui/library-badge";

import { DownloadBestButton } from "./download-best";
import type { SeasonChoice } from "./held-seasons";
import { PlexButton } from "./plex-button";
import { WaitButton } from "./wait-button";
import { showsWatchPanel, type TitleWatchState } from "./wait-state";

const MOBILE_POSTER_WIDTH = 96;
const DESKTOP_POSTER_WIDTH = 256;
const OVERVIEW_CLAMP_LINES = 4;
const OVERVIEW_MAX_WIDTH = 760;

function formatRuntime(minutes: number, t: Translate): string {
	if (minutes < 60) {
		return t("runtime.minutesOnly", { minutes });
	}
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	return rest === 0
		? t("runtime.hoursOnly", { hours })
		: t("runtime.hoursMinutes", { hours, minutes: rest });
}

/** Picks common.votes.one/few/many: Slavic rules for ru, one vs many for en. */
function votesWord(
	count: number,
	locale: AppLocale,
	t: (key: string) => string,
): string {
	if (locale === "en") {
		return count === 1 ? t("votes.one") : t("votes.many");
	}
	const mod10 = count % 10;
	const mod100 = count % 100;
	if (mod10 === 1 && mod100 !== 11) {
		return t("votes.one");
	}
	if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
		return t("votes.few");
	}
	return t("votes.many");
}

function ratingColor(value: number): "success" | "warning" | "error" {
	if (value >= 7) {
		return "success";
	}
	if (value >= 5) {
		return "warning";
	}
	return "error";
}

function ratingTextClass(value: number): string {
	if (value >= 7) {
		return "text-green-vivid";
	}
	if (value >= 5) {
		return "text-yellow-vivid";
	}
	return "text-red-vivid";
}

function FilledStarIcon(props: SVGProps<SVGSVGElement>) {
	return <Star {...props} fill="currentColor" />;
}

type TitleWatchView = {
	id: string;
	topicUrl: string | null;
	kind: "films" | "tv" | null;
	watch: TitleWatchState;
	source: "auto-qb" | "manual";
	season: number | null;
	waitingOutcome: string | null;
	waitingOutcomeDetail: string | null;
	lastCheckedAt: string | null;
	lastChangedAt: string | null;
	lastError: string | null;
	progress: { have: number; total: number } | null;
};

function episodeProgressLabel(
	watch: TitleWatchView | null,
	t: Translate,
): string {
	if (!watch?.progress) {
		return t("detail.episodeProgressUnknown");
	}
	return t("detail.episodeProgress", {
		have: watch.progress.have,
		total: watch.progress.total,
	});
}

function episodeProgressVariant(
	watch: TitleWatchView | null,
): "success" | "accent" | "neutral" {
	if (!watch?.progress) {
		return "neutral";
	}
	return watch.progress.have >= watch.progress.total ? "success" : "accent";
}

function TitleWatchPanel({
	titleId,
	watch,
}: {
	titleId: string;
	watch: TitleWatchView | null;
}) {
	const { t } = useTranslation("title");
	const { bcp47 } = useLocale();
	const toast = useToast();
	const queryClient = useQueryClient();

	const setWatchMutation = useMutation({
		...trpc.title.setWatch.mutationOptions(),
		onSuccess: async () => {
			await queryClient.invalidateQueries({
				queryKey: trpc.title.get.queryKey({ id: titleId }),
			});
		},
		onError: (error) => {
			toast({
				type: "error",
				body: error.message || t("watch.setFailed"),
			});
		},
	});

	const checkNowMutation = useMutation({
		...trpc.title.checkNow.mutationOptions(),
		onSuccess: async (result) => {
			await queryClient.invalidateQueries({
				queryKey: trpc.title.get.queryKey({ id: titleId }),
			});
			await queryClient.invalidateQueries({
				queryKey: trpc.title.torrents.pathKey(),
			});

			if (result.status === "unchanged") {
				toast({ body: t("watch.unchanged") });
			} else if (result.status === "updated") {
				toast({
					body: result.applied ? t("watch.updatedApplied") : t("watch.updated"),
				});
			} else {
				toast({
					type: "error",
					body: result.message || t("watch.checkFailed"),
				});
			}
		},
		onError: (error) => {
			toast({
				type: "error",
				body: error.message || t("watch.checkFailed"),
			});
		},
	});

	const unfollowMutation = useMutation({
		...trpc.title.watchlistRemove.mutationOptions(),
		onSuccess: () =>
			Promise.all(
				[
					trpc.title.get,
					trpc.title.waitDetails,
					trpc.title.watchlist,
					trpc.title.watchlistOverview,
				].map((procedure) =>
					queryClient.invalidateQueries({ queryKey: procedure.pathKey() }),
				),
			),
		onError: (error) => {
			toast({
				type: "error",
				body: error.message || t("watch.setFailed"),
			});
		},
	});

	const progressLabel = episodeProgressLabel(watch, t);
	const segmentValue =
		watch?.watch === "paused"
			? "paused"
			: watch?.watch === "tracking"
				? "tracking"
				: "off";

	return (
		<VStack gap={2} width="100%">
			<HStack gap={3} vAlign="center" wrap="wrap">
				<Heading level={2}>{t("watch.heading")}</Heading>
				<HStack gap={1} vAlign="center">
					<StatusDot
						label={progressLabel}
						variant={episodeProgressVariant(watch)}
					/>
					<Text type="supporting">{progressLabel}</Text>
				</HStack>
			</HStack>
			<HStack gap={3} vAlign="center" wrap="wrap">
				{segmentValue === "off" ? (
					<Button
						isLoading={setWatchMutation.isPending}
						label={t("watch.follow")}
						onClick={() =>
							setWatchMutation.mutate({
								id: titleId,
								watch: "tracking",
							})
						}
						variant="secondary"
					/>
				) : (
					<SegmentedControl
						isDisabled={setWatchMutation.isPending}
						label={t("watch.statusLabel")}
						onChange={(value) => {
							if (value !== "tracking" && value !== "paused") {
								return;
							}
							setWatchMutation.mutate({
								id: titleId,
								watch: value,
							});
						}}
						size="sm"
						value={segmentValue}
					>
						<SegmentedControlItem
							label={t("watch.tracking")}
							value="tracking"
						/>
						<SegmentedControlItem label={t("watch.paused")} value="paused" />
					</SegmentedControl>
				)}
				<Button
					isLoading={checkNowMutation.isPending}
					label={t("watch.checkNow")}
					onClick={() => checkNowMutation.mutate({ id: titleId })}
					variant="ghost"
				/>
				{watch && segmentValue !== "off" ? (
					<Button
						isLoading={unfollowMutation.isPending}
						label={t("watch.unfollow")}
						onClick={() => unfollowMutation.mutate({ id: watch.id })}
						variant="ghost"
					/>
				) : null}
			</HStack>
			{watch?.lastError ? (
				<Banner
					container="section"
					description={watch.lastError}
					status="error"
					title={t("watch.checkErrorTitle")}
				/>
			) : null}
			{watch?.lastCheckedAt ? (
				<Text type="supporting">
					{t("watch.lastChecked", {
						datetime: new Date(watch.lastCheckedAt).toLocaleString(bcp47),
					})}
				</Text>
			) : null}
		</VStack>
	);
}

type CrewMember = { id?: number; name: string; job: string };

export type TitleHeroProps = {
	titleId: string;
	titleName: string;
	facet: "films" | "tv" | null;
	meta: {
		poster: string | null;
		backdrop: string | null;
		overview: string | null;
		year: number | null;
		lastAirYear: number | null;
		genres: string[];
		runtimeMinutes: number | null;
		status: string | null;
		seasons: number | null;
		originalName: string | null;
		alternativeNames: string[];
		crew: CrewMember[];
		facts?: {
			tagline: string | null;
			countries: string[];
			networks: string[];
			releaseDate: string | null;
			episodes: number | null;
		};
	};
	ratings: Array<{
		source: string;
		status: string;
		value?: number;
		voteCount?: number | null;
	}>;
	watch: TitleWatchView | null;
	/** Whether the Title is already in the downloads. */
	libraryStatus: LibraryStatus | undefined;
	/** tv: the ones that can be downloaded, the newest first. */
	seasons: SeasonChoice[];
	/** tv: finished seasons out of all, so two of five don't read as "Downloaded". */
	heldSeasons: { have: number; total: number };
	/** The tracker release behind a Title without TMDB metadata. */
	release: { title: string; topicUrl: string | null } | null;
	/** «Жду» is offered only for TMDB titles with full metadata (see canWaitFor). */
	canWait: boolean;
	onOpenPoster: () => void;
	onOpenTorrents: () => void;
};

/** "2008–2013" for a finished series, "1989 – …" for a running one. */
function yearsLabel(
	facet: "films" | "tv" | null,
	meta: TitleHeroProps["meta"],
): string | null {
	if (meta.year === null) {
		return null;
	}
	if (facet !== "tv") {
		return String(meta.year);
	}
	const isFinished = meta.status === "Ended" || meta.status === "Canceled";
	if (!isFinished) {
		return `${meta.year} – …`;
	}
	return meta.lastAirYear !== null && meta.lastAirYear !== meta.year
		? `${meta.year}–${meta.lastAirYear}`
		: String(meta.year);
}

function countryNames(codes: string[], bcp47: string): string {
	const names = new Intl.DisplayNames([bcp47], { type: "region" });
	return codes
		.map((code) => {
			try {
				return names.of(code) ?? code;
			} catch {
				return code;
			}
		})
		.join(", ");
}

function CrewLinks({ members }: { members: CrewMember[] }) {
	return members.map((member, index) => (
		<Text key={`${member.id ?? ""}${member.name}`} type="inherit">
			{index > 0 ? ", " : ""}
			{member.id != null ? (
				<Link color="primary" hasUnderline href={personHref(member.id)}>
					{member.name}
				</Link>
			) : (
				member.name
			)}
		</Text>
	));
}

function TitleFactsList({
	facet,
	meta,
}: Pick<TitleHeroProps, "facet" | "meta">) {
	const { t } = useTranslation("title");
	const { bcp47 } = useLocale();
	const { isMobile } = useAppShellMobile();
	const { facts } = meta;

	const crew = new Map<string, CrewMember[]>();
	for (const member of meta.crew) {
		const job = t(`detail.crewJobs.${member.job}`, {
			defaultValue: member.job,
		});
		const members = crew.get(job) ?? [];
		if (!members.some((known) => known.name === member.name)) {
			members.push(member);
		}
		crew.set(job, members);
	}

	const plain: Array<[string, string | null]> = [
		[
			t(facet === "tv" ? "facts.firstAired" : "facts.released"),
			facts?.releaseDate
				? new Date(`${facts.releaseDate}T00:00:00`).toLocaleDateString(bcp47, {
						day: "numeric",
						month: "long",
						year: "numeric",
					})
				: null,
		],
		[
			t("facts.country"),
			facts && facts.countries.length > 0
				? countryNames(facts.countries, bcp47)
				: null,
		],
		[t("facts.network"), facts?.networks.join(", ") || null],
		[t("detail.alsoKnownAs"), meta.alternativeNames.join(" · ") || null],
	];
	const filled = plain.filter((fact): fact is [string, string] => !!fact[1]);
	if (crew.size === 0 && filled.length === 0) {
		return null;
	}

	return (
		<MetadataList
			columns={isMobile ? "single" : "multi"}
			label={{ position: isMobile ? "start" : "top" }}
		>
			{[
				...[...crew.entries()].map(([job, members]) => (
					<MetadataListItem key={job} label={job}>
						<Text>
							<CrewLinks members={members} />
						</Text>
					</MetadataListItem>
				)),
				...filled.map(([label, value]) => (
					<MetadataListItem key={label} label={label}>
						{value}
					</MetadataListItem>
				)),
			]}
		</MetadataList>
	);
}

function TitleRatings({ ratings }: Pick<TitleHeroProps, "ratings">) {
	const { t } = useTranslation("title");
	const { t: tCommon } = useTranslation("common");
	const { locale, bcp47 } = useLocale();

	return ratings.map((rating) => {
		if (rating.status !== "ok" || rating.value == null) {
			return null;
		}
		const source = t(`detail.ratingSources.${rating.source}`, {
			defaultValue: rating.source,
		});
		return (
			<HStack key={rating.source} gap={2} vAlign="center">
				<HStack gap={1} vAlign="center">
					<Icon
						color={ratingColor(rating.value)}
						icon={FilledStarIcon}
						size="sm"
					/>
					<Text
						className={ratingTextClass(rating.value)}
						hasTabularNumbers
						size="2xl"
						weight="bold"
					>
						{rating.value.toLocaleString(bcp47, {
							minimumFractionDigits: 1,
							maximumFractionDigits: 1,
						})}
					</Text>
				</HStack>
				<Text type="supporting">
					{rating.voteCount != null
						? t("detail.ratingWithVotes", {
								source,
								count: rating.voteCount.toLocaleString(bcp47),
								votesWord: votesWord(rating.voteCount, locale, tCommon),
							})
						: source}
				</Text>
			</HStack>
		);
	});
}

function Overview({ text }: { text: string }) {
	const { t } = useTranslation("title");
	const { isMobile } = useAppShellMobile();
	const [isExpanded, setIsExpanded] = useState(false);
	const isLong = text.length > (isMobile ? 180 : 420);

	return (
		<VStack gap={1} hAlign="start" maxWidth={OVERVIEW_MAX_WIDTH}>
			<Text
				hasTruncateTooltip={false}
				maxLines={isLong && !isExpanded ? OVERVIEW_CLAMP_LINES : 0}
				type="body"
			>
				{text}
			</Text>
			{isLong ? (
				<Button
					aria-expanded={isExpanded}
					label={isExpanded ? t("detail.showLess") : t("detail.showMore")}
					onClick={() => setIsExpanded((expanded) => !expanded)}
					size="sm"
					variant="ghost"
				/>
			) : null}
		</VStack>
	);
}

export function TitleHero({
	titleId,
	titleName,
	facet,
	meta,
	ratings,
	watch,
	libraryStatus,
	heldSeasons,
	seasons,
	release,
	canWait,
	onOpenPoster,
	onOpenTorrents,
}: TitleHeroProps) {
	const { t } = useTranslation("title");
	const { t: tCommon } = useTranslation("common");
	const { isMobile } = useAppShellMobile();

	const showOriginalName =
		meta.originalName != null &&
		meta.originalName.trim().length > 0 &&
		meta.originalName.toLowerCase() !== titleName.toLowerCase();

	/** Without a picture the space goes to the text: an empty frame says nothing. */
	const poster = meta.poster ? (
		<VStack
			aria-label={t("detail.openPosterAria", { title: titleName })}
			as="button"
			className="shrink-0 cursor-pointer rounded-lg focus-visible:outline focus-visible:outline-accent"
			onClick={onOpenPoster}
			width={isMobile ? MOBILE_POSTER_WIDTH : DESKTOP_POSTER_WIDTH}
		>
			<AspectRatio
				className="overflow-hidden rounded-lg bg-muted shadow-lg"
				fit="cover"
				ratio={2 / 3}
			>
				<img alt={titleName} src={meta.poster} />
			</AspectRatio>
		</VStack>
	) : null;

	const keyFacts = [
		yearsLabel(facet, meta),
		facet === "films" && meta.runtimeMinutes != null
			? formatRuntime(meta.runtimeMinutes, tCommon)
			: null,
		facet === "tv" && meta.seasons != null
			? t("detail.seasonsCount", { count: meta.seasons })
			: null,
		facet === "tv" && meta.facts?.episodes != null
			? t("seasons.episodes", { count: meta.facts.episodes })
			: null,
		facet === "tv" && meta.status
			? t(`status.${meta.status}`, { defaultValue: meta.status })
			: null,
	].filter((fact) => fact !== null);

	const heading = (
		<VStack gap={1}>
			<Heading
				level={1}
				textWrap="balance"
				type={isMobile ? undefined : "display-2"}
			>
				{titleName}
			</Heading>
			{showOriginalName ? (
				<Text color="secondary" type={isMobile ? "body" : "large"}>
					{meta.originalName}
				</Text>
			) : null}
		</VStack>
	);

	const summary = (
		<VStack gap={2}>
			<HStack gap={2} vAlign="center" wrap="wrap">
				{facet ? (
					<Badge
						label={facet === "films" ? t("detail.film") : t("detail.series")}
						variant="teal"
					/>
				) : null}
				{libraryStatus ? (
					<LibraryBadge
						label={
							libraryStatus === "downloaded" &&
							heldSeasons.have > 0 &&
							heldSeasons.have < heldSeasons.total
								? t("library.seasons", heldSeasons)
								: undefined
						}
						status={libraryStatus}
					/>
				) : null}
				{keyFacts.length > 0 ? (
					<Text hasTabularNumbers>{keyFacts.join(" · ")}</Text>
				) : null}
			</HStack>
			{meta.genres.length > 0 ? (
				<Text type="supporting">{meta.genres.join(" · ")}</Text>
			) : null}
		</VStack>
	);

	const isOut =
		facet === "tv"
			? seasons.length > 0
			: !meta.facts?.releaseDate ||
				daysUntil(meta.facts.releaseDate, new Date()) <= 0;
	/** A film is had once; a series may lack a season or want a better one. */
	const canDownload =
		canWait &&
		!(facet === "films" && libraryStatus) &&
		(facet === "films" || seasons.length > 0);
	/** Before the premiere waiting is the thing to do. */
	const isDownloadFirst = canDownload && isOut;

	const waitButton = canWait ? (
		<WaitButton
			isFullWidth={isMobile}
			isPrimary={!isDownloadFirst && !libraryStatus}
			titleId={titleId}
			watch={watch}
		/>
	) : null;
	const actions = (
		<VStack gap={3} width="100%">
			{isDownloadFirst ? null : waitButton}
			<HStack gap={2} vAlign="start" wrap="wrap">
				<PlexButton isFullWidth={isMobile} titleId={titleId} />
				{canDownload ? (
					<DownloadBestButton
						isFullWidth={isMobile}
						isPrimary={isDownloadFirst}
						onOpenTorrents={onOpenTorrents}
						seasons={facet === "tv" ? seasons : null}
						titleId={titleId}
					/>
				) : null}
				<Button
					icon={<Icon icon={Download} size="sm" />}
					label={t("detail.toTorrents")}
					onClick={onOpenTorrents}
					variant="secondary"
					width={isMobile ? "100%" : undefined}
				/>
				{release?.topicUrl ? (
					<Button
						href={release.topicUrl}
						icon={<Icon icon="externalLink" size="sm" />}
						label={t("torrents.onTracker")}
						rel="noopener noreferrer"
						target="_blank"
						variant="secondary"
					/>
				) : null}
				{release && meta.year !== null ? (
					<Button
						href={`/title?q=${encodeURIComponent(titleName)}`}
						icon={<Icon icon="search" size="sm" />}
						label={t("detail.findInCatalog")}
						variant="secondary"
					/>
				) : null}
			</HStack>
			{isDownloadFirst ? waitButton : null}
		</VStack>
	);

	const details = (
		<>
			{ratings.some((rating) => rating.status === "ok") ? (
				<HStack gap={5} vAlign="center" wrap="wrap">
					<TitleRatings ratings={ratings} />
				</HStack>
			) : null}
			{actions}
			{meta.facts?.tagline ? (
				<Text color="secondary" type="large">
					{meta.facts.tagline}
				</Text>
			) : null}
			{meta.overview ? <Overview text={meta.overview} /> : null}
			{release ? (
				<Text color="secondary" wordBreak="break-word">
					{release.title}
				</Text>
			) : null}
			<TitleFactsList facet={facet} meta={meta} />
			{showsWatchPanel(facet, watch) ? (
				<TitleWatchPanel titleId={titleId} watch={watch} />
			) : null}
		</>
	);

	const content = isMobile ? (
		<VStack
			className={meta.backdrop ? "relative pt-32" : "relative"}
			gap={4}
			padding={4}
			width="100%"
		>
			<BackButton
				className={
					meta.backdrop
						? "absolute start-3 top-3 rounded-full bg-(--glass-overlay)"
						: undefined
				}
			/>
			<HStack gap={3} vAlign="end" width="100%" wrap="nowrap">
				{poster}
				<StackItem className="min-w-0" size="fill">
					{heading}
				</StackItem>
			</HStack>
			{summary}
			{details}
		</VStack>
	) : (
		<HStack
			className="relative"
			gap={6}
			padding={6}
			vAlign="start"
			width="100%"
			wrap="nowrap"
		>
			{poster}
			<StackItem className="min-w-0" size="fill">
				<VStack gap={4} width="100%">
					{heading}
					{summary}
					{details}
				</VStack>
			</StackItem>
		</HStack>
	);

	if (!meta.backdrop) {
		return (
			<Section className="overflow-hidden rounded-xl" padding={0}>
				{content}
			</Section>
		);
	}

	return (
		<MediaTheme mode="dark">
			<Section
				className="relative isolate overflow-hidden bg-body text-primary"
				padding={0}
			>
				<img
					alt=""
					className={`absolute inset-x-0 top-0 w-full object-cover ${
						isMobile ? "h-72 object-center" : "h-full object-top"
					}`}
					src={meta.backdrop}
				/>
				<VStack
					aria-hidden
					className={`absolute inset-x-0 top-0 bg-linear-to-t from-body ${
						isMobile ? "h-72 via-body/50 to-transparent" : "h-full to-body/30"
					}`}
				/>
				{isMobile ? null : (
					<VStack
						aria-hidden
						className="absolute inset-0 bg-linear-to-r from-body via-body/80 to-transparent"
					/>
				)}
				{content}
			</Section>
		</MediaTheme>
	);
}
