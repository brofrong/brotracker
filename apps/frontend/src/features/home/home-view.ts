import type { AppRouter } from "@brotracker/backend/appRouter";
import type { inferRouterOutputs } from "@trpc/server";

import type { Translate } from "#/shared/i18n/translate";
import { formatBytes } from "#/shared/lib/format";

type Outputs = inferRouterOutputs<AppRouter>;
type HomeOutputs = Outputs["home"];

export type DiscoverData = Extract<HomeOutputs["discover"], { status: "ok" }>;
export type DiscoverFeeds = DiscoverData["feeds"];
export type FeedId = keyof DiscoverFeeds;
export type FeedState = DiscoverFeeds[FeedId];
export type DiscoverItem = Extract<
	FeedState,
	{ status: "ok" }
>["items"][number];
export type SpotlightItem = DiscoverData["spotlight"][number];
export type TitleStatuses = Outputs["title"]["statuses"];
export type TransferPulseData = HomeOutputs["transferPulse"];
export type TitleNewsItem = Extract<
	Extract<HomeOutputs["compose"]["widgets"][string], { status: "ok" }>["data"],
	{ items: unknown }
>["items"][number];

/** Every list failed: TMDB itself is out of reach, so one message replaces the page's lists. */
export function isTmdbDown(data: DiscoverData): boolean {
	return Object.values(data.feeds).every((feed) => feed.status === "error");
}

/** "13 янв." from YYYY-MM-DD; the day is a calendar date, so no time zone may shift it. */
export function formatReleaseDay(date: string, bcp47: string): string | null {
	const time = Date.parse(`${date}T00:00:00Z`);
	if (Number.isNaN(time)) {
		return null;
	}
	return new Date(time).toLocaleDateString(bcp47, {
		day: "numeric",
		month: "short",
		timeZone: "UTC",
	});
}

export type PulseMood = "offline" | "downloading" | "seeding" | "quiet";

/** One word for what the engine is doing right now. */
export function pulseMood(live: TransferPulseData["live"]): PulseMood {
	if (!live) {
		return "offline";
	}
	if (live.downloading > 0) {
		return "downloading";
	}
	return live.seeding > 0 ? "seeding" : "quiet";
}

export type PulsePoint = { t: number; down: number; up: number };

/**
 * Points for the mirrored line: downloads above zero, uploads below it. The
 * reading that came with this poll is added, so the line moves between the
 * backend's 15-second samples.
 */
export function pulsePoints(
	data: TransferPulseData,
	updatedAt: number,
): PulsePoint[] {
	const points = data.recentSpeeds.map((point) => ({
		t: Date.parse(point.t),
		down: point.downloadSpeed,
		up: -point.uploadSpeed,
	}));
	const last = points.at(-1)?.t ?? 0;
	if (data.live && updatedAt > last) {
		points.push({
			t: updatedAt,
			down: data.live.downloadSpeed,
			up: -data.live.uploadSpeed,
		});
	}
	return points;
}

const NEWS_KEYS: Record<TitleNewsItem["kind"], string> = {
	"torrent-updated": "torrentUpdated",
	"progress-changed": "progressChanged",
	completed: "completed",
	"download-started": "downloadStarted",
	downloaded: "downloaded",
	"add-failed": "addFailed",
};
/** Less than this is a rebuilt file list, not new episodes. */
const NOTABLE_GROWTH = 10 * 1024 ** 2;

/** What happened, in one line; keys live in the `home` namespace. */
export function newsText(
	item: Pick<TitleNewsItem, "kind" | "message" | "previousSize" | "newSize">,
	t: Translate,
): string {
	const { kind, message, previousSize, newSize } = item;
	const growth = previousSize && newSize ? newSize - previousSize : 0;
	if (kind === "torrent-updated" && growth >= NOTABLE_GROWTH) {
		return t("updates.events.torrentGrew", { size: formatBytes(growth) });
	}
	const text = t(`updates.events.${NEWS_KEYS[kind]}`);
	// The other messages are release names and tracker errors, too long for a line.
	const isCount = kind === "completed" || kind === "progress-changed";
	return isCount && message ? `${text} · ${message}` : text;
}
