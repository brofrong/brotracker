import type { AppRouter } from "@brotracker/backend/appRouter";
import type { inferRouterOutputs } from "@trpc/server";

type HomeOutputs = inferRouterOutputs<AppRouter>["home"];

export type DiscoverData = Extract<HomeOutputs["discover"], { status: "ok" }>;
export type DiscoverFeeds = DiscoverData["feeds"];
export type FeedId = keyof DiscoverFeeds;
export type FeedState = DiscoverFeeds[FeedId];
export type DiscoverItem = Extract<
	FeedState,
	{ status: "ok" }
>["items"][number];
export type SpotlightItem = DiscoverData["spotlight"][number];
export type TitleMarks = HomeOutputs["titleMarks"];
export type TitleMark = TitleMarks[string];
export type TransferPulseData = HomeOutputs["transferPulse"];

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
