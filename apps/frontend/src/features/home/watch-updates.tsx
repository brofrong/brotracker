"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
	CircleCheck,
	Download,
	ListPlus,
	type LucideIcon,
	RefreshCw,
	TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatRelativeTime } from "#/shared/lib/relative-time";
import { tmdbImageAt } from "#/shared/lib/tmdb-image";
import { trpc } from "#/shared/lib/trpc";
import { toneStyle, usePosterHue } from "#/shared/ui/title-card";

import { newsText, type TitleNewsItem } from "./home-view";

const MAX_NEWS = 6;
const MAX_NEWS_PHONE = 4;

const ICONS: Record<TitleNewsItem["kind"], LucideIcon> = {
	"torrent-updated": RefreshCw,
	"progress-changed": ListPlus,
	completed: CircleCheck,
	"download-started": Download,
	downloaded: CircleCheck,
	"add-failed": TriangleAlert,
};

function NewsCard({ item }: { item: TitleNewsItem }) {
	const { t } = useTranslation("home");
	const { bcp47 } = useLocale();
	const [brokenPoster, setBrokenPoster] = useState<string | null>(null);
	const small = tmdbImageAt(item.poster, "w154");
	const poster = small !== brokenPoster ? small : null;
	const [hue, measurePoster] = usePosterHue(poster);
	const EventIcon = ICONS[item.kind];

	return (
		<Link
			className="title-tone title-news"
			params={{ id: item.titleId }}
			style={toneStyle(hue)}
			to="/title/$id"
		>
			<span className="title-news-art">
				{poster ? (
					<img
						alt=""
						decoding="async"
						loading="lazy"
						onError={() => setBrokenPoster(poster)}
						onLoad={measurePoster}
						src={poster}
					/>
				) : (
					<span aria-hidden>{item.titleName.trim().charAt(0)}</span>
				)}
			</span>
			<span className="title-news-text">
				<span className="title-news-name">{item.titleName}</span>
				<span className="title-news-event">
					<EventIcon aria-hidden />
					{newsText(item, t)}
				</span>
				<time
					className="title-news-time"
					dateTime={item.createdAt}
					title={new Date(item.createdAt).toLocaleString(bcp47)}
				>
					{formatRelativeTime(item.createdAt, new Date(), bcp47)}
				</time>
			</span>
		</Link>
	);
}

/** The latest news of the user's own Titles. Takes no space until there is some. */
export function WatchUpdates() {
	const { t } = useTranslation("home");
	const { isMobile } = useAppShellMobile();
	const query = useQuery(
		trpc.home.compose.queryOptions({
			widgets: [{ key: "feed", widget: "titleWatchFeed" }],
		}),
	);

	if (query.isError) {
		return <Text color="secondary">{t("updates.loadFailed")}</Text>;
	}
	const feed = query.data?.widgets.feed;
	if (feed?.status !== "ok" || !("items" in feed.data)) {
		return null;
	}

	return (
		<VStack gap={3} width="100%">
			<Heading level={2}>{t("updates.heading")}</Heading>
			<Grid columns={{ minWidth: 280, max: 3 }} gap={3} width="100%">
				{feed.data.items
					.slice(0, isMobile ? MAX_NEWS_PHONE : MAX_NEWS)
					.map((item) => (
						<NewsCard item={item} key={item.id} />
					))}
			</Grid>
		</VStack>
	);
}
