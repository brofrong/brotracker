"use client";

import { Heading } from "@astryxdesign/core/Heading";
import { List, ListItem } from "@astryxdesign/core/List";
import { VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { trpc } from "#/shared/lib/trpc";

const MAX_UPDATES = 5;

type UpdateKind =
	| "torrent-updated"
	| "progress-changed"
	| "completed"
	| "check-failed"
	| "download-started"
	| "downloaded"
	| "add-failed";

const EVENT_KEYS: Record<UpdateKind, string> = {
	"torrent-updated": "updates.events.torrentUpdated",
	"progress-changed": "updates.events.progressChanged",
	completed: "updates.events.completed",
	"check-failed": "updates.events.checkFailed",
	"download-started": "updates.events.downloadStarted",
	downloaded: "updates.events.downloaded",
	"add-failed": "updates.events.addFailed",
};

function eventVariant(kind: UpdateKind): "success" | "error" | "accent" {
	if (kind === "check-failed" || kind === "add-failed") return "error";
	if (kind === "progress-changed") return "accent";
	return "success";
}

function formatTime(createdAt: string, bcp47: string): string {
	return new Date(createdAt).toLocaleString(bcp47, {
		day: "2-digit",
		month: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
	});
}

/** Latest news about the user's own Titles. Takes no space until there is some. */
export function WatchUpdates() {
	const navigate = useNavigate();
	const { t } = useTranslation("home");
	const { bcp47 } = useLocale();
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
			<List hasDividers>
				{feed.data.items.slice(0, MAX_UPDATES).map((item) => {
					const event = t(EVENT_KEYS[item.kind]);
					const details = [item.titleName ? event : null, item.message]
						.filter(Boolean)
						.join(" · ");
					return (
						<ListItem
							description={details || undefined}
							endContent={
								<Text type="supporting">
									{formatTime(item.createdAt, bcp47)}
								</Text>
							}
							key={item.id}
							label={item.titleName ?? event}
							onClick={() =>
								void navigate({
									to: "/title/$id",
									params: { id: item.titleId },
								})
							}
							startContent={
								<StatusDot label={event} variant={eventVariant(item.kind)} />
							}
						/>
					);
				})}
			</List>
		</VStack>
	);
}
