"use client";

import { Skeleton } from "@astryxdesign/core/Skeleton";
import { VStack } from "@astryxdesign/core/Stack";
import { Link } from "@tanstack/react-router";
import {
	CircleCheck,
	Clock,
	Download,
	type LucideIcon,
	Star,
} from "lucide-react";
import { type CSSProperties, useState } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { accentColor } from "#/shared/lib/accent";
import { hexToRgb, rgbToOklch } from "#/shared/lib/color";
import { knownPosterHue, loadPosterHue } from "#/shared/lib/poster-hue";
import { useAccent } from "#/shared/ui/theme-provider";

export type TitleCardData = {
	titleId: string;
	name: string;
	poster: string | null;
	year: number | null;
	kind: "films" | "tv";
	rating: number | null;
};

/** What the user already has or awaits; see `useTitleStatuses`. */
export type TitleCardStatus = {
	status: "downloaded" | "downloading" | "waiting";
	/** 0–1 while downloading, when known. */
	progress: number | null;
};

type TitleCardProps = {
	item: TitleCardData;
	status?: TitleCardStatus;
	/** `fixed` (default) for carousels, `fill` to take a grid cell. */
	width?: "fixed" | "fill";
	onOpen?: () => void;
};

const STATUS_ICONS: Record<TitleCardStatus["status"], LucideIcon> = {
	downloaded: CircleCheck,
	downloading: Download,
	waiting: Clock,
};

const WIDTH_CLASS = { fixed: "w-44 shrink-0", fill: "w-full" } as const;

type Hue = number | null | undefined;

/** What `.title-tone` paints with. No hue: the same plate without color. */
export function toneStyle(hue: Hue): CSSProperties {
	return {
		"--card-hue": hue ?? 0,
		"--card-tint": hue == null ? 0 : 1,
	} as CSSProperties;
}

/** The poster's hue: at once when it was measured before, else after it loads. */
export function usePosterHue(poster: string | null): [Hue, () => void] {
	const [measured, setMeasured] = useState<{ poster: string; hue: Hue }>();
	if (!poster) {
		return [undefined, () => undefined];
	}
	const hue =
		measured?.poster === poster ? measured.hue : knownPosterHue(poster);
	const measure = () => {
		if (hue === undefined) {
			void loadPosterHue(poster).then((next) =>
				setMeasured({ poster, hue: next }),
			);
		}
	};
	return [hue, measure];
}

/**
 * A poster on a plate of its own color. The hue is the card's (`--card-hue`),
 * lightness and chroma are the theme's, so text reads the same on every card.
 * The plate doubles as the download bar. Plain elements, because the look is
 * all in title-card.css and none of it is a surface of the design system.
 */
export function TitleCard({
	item,
	status,
	width = "fixed",
	onOpen,
}: TitleCardProps) {
	const { t } = useTranslation("title");
	const { bcp47 } = useLocale();
	const { accent } = useAccent();
	const [brokenPoster, setBrokenPoster] = useState<string | null>(null);
	const poster = item.poster !== brokenPoster ? item.poster : null;
	const [posterHue, measurePoster] = usePosterHue(poster);
	const hue = poster ? posterHue : rgbToOklch(hexToRgb(accentColor(accent))).h;

	const progress =
		status?.status === "downloading" ? status.progress : undefined;
	const filled = status?.status === "downloaded" ? 1 : (progress ?? 0);
	const StatusIcon = status ? STATUS_ICONS[status.status] : null;

	return (
		<Link
			className={`title-tone title-card ${WIDTH_CLASS[width]}`}
			data-status={status?.status}
			onClick={onOpen}
			style={{ ...toneStyle(hue), "--card-filled": filled } as CSSProperties}
			params={{ id: item.titleId }}
			to="/title/$id"
		>
			<span className="title-card-body">
				<span className="title-card-art">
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
						<span aria-hidden className="title-card-letter">
							{item.name.trim().charAt(0).toUpperCase()}
						</span>
					)}
				</span>
				<span className="title-card-plate">
					{status && StatusIcon ? (
						<span className="title-card-tab">
							<StatusIcon aria-hidden />
							{progress != null ? (
								<>
									<span className="sr-only">{t("card.downloading")} </span>
									{t("card.progress", { percent: Math.floor(progress * 100) })}
								</>
							) : (
								t(`card.${status.status}`)
							)}
						</span>
					) : null}
					<span className="title-card-name">{item.name}</span>
					<span className="title-card-meta">
						<span>
							{[
								item.kind === "films" ? t("card.film") : t("card.series"),
								item.year,
							]
								.filter(Boolean)
								.join(" · ")}
						</span>
						{item.rating != null ? (
							<span className="title-card-rating">
								<Star aria-hidden fill="currentColor" />
								<span className="sr-only">{t("card.rating")} </span>
								{item.rating.toLocaleString(bcp47, {
									minimumFractionDigits: 1,
									maximumFractionDigits: 1,
								})}
							</span>
						) : null}
					</span>
				</span>
			</span>
		</Link>
	);
}

/** Placeholder with the card's proportions. `index` staggers the pulse. */
export function TitleCardSkeleton({
	index = 0,
	width = "fixed",
}: {
	index?: number;
	width?: TitleCardProps["width"];
}) {
	return (
		<VStack aria-hidden className={`title-card-skeleton ${WIDTH_CLASS[width]}`}>
			<Skeleton
				className="aspect-2/3"
				height="auto"
				index={index}
				radius="none"
			/>
			<span className="title-card-plate">
				<Skeleton height={16} index={index} width="80%" />
				<Skeleton height={12} index={index} width="50%" />
			</span>
		</VStack>
	);
}
