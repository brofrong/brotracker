"use client";

import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Center } from "@astryxdesign/core/Center";
import { HoverCard } from "@astryxdesign/core/HoverCard";
import { Icon } from "@astryxdesign/core/Icon";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { VStack } from "@astryxdesign/core/Stack";
import {
	AudioLines,
	BookOpen,
	Clapperboard,
	Gamepad2,
	type LucideIcon,
	MonitorCog,
	Package,
	Tv,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { ReleaseKind } from "./release-kind";
import type { ReleaseCoverState } from "./use-covers";

export const KIND_ICONS: Record<ReleaseKind, LucideIcon> = {
	films: Clapperboard,
	tv: Tv,
	games: Gamepad2,
	software: MonitorCog,
	audio: AudioLines,
	books: BookOpen,
	other: Package,
};

const WIDTH = 56;
const PREVIEW_WIDTH = 260;

/**
 * Small cover of a release; hovering shows it large. Without one it is the
 * icon of the release's kind, so a list still reads at a glance.
 */
export function ReleaseCover({
	cover,
	kind,
	title,
}: {
	cover: ReleaseCoverState;
	kind: ReleaseKind;
	title: string;
}) {
	const { t } = useTranslation("search");
	const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
	const url =
		cover.status === "ready" && cover.url !== brokenUrl ? cover.url : null;

	if (!url) {
		return (
			<VStack className="shrink-0 overflow-hidden rounded-md" width={WIDTH}>
				<AspectRatio className="bg-muted" ratio={2 / 3}>
					{cover.status === "loading" ? (
						<Skeleton height="100%" width="100%" />
					) : (
						<Center height="100%" width="100%">
							<Icon color="secondary" icon={KIND_ICONS[kind]} size="md" />
						</Center>
					)}
				</AspectRatio>
			</VStack>
		);
	}

	return (
		<HoverCard
			content={
				<VStack className="overflow-hidden rounded-md" width={PREVIEW_WIDTH}>
					<img alt={title} className="w-full" decoding="async" src={url} />
				</VStack>
			}
			label={t("release.cover")}
			placement="end"
		>
			<VStack className="shrink-0 overflow-hidden rounded-md" width={WIDTH}>
				<AspectRatio className="bg-muted" fit="cover" ratio={2 / 3}>
					<img
						alt=""
						decoding="async"
						loading="lazy"
						onError={() => setBrokenUrl(url)}
						src={url}
					/>
				</AspectRatio>
			</VStack>
		</HoverCard>
	);
}
