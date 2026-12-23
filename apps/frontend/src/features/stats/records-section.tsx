"use client";

import { Grid } from "@astryxdesign/core/Grid";
import { useQuery } from "@tanstack/react-query";
import {
	CalendarArrowDown,
	CalendarArrowUp,
	Clapperboard,
	Flame,
	Gauge,
	Gem,
	Library,
	Rocket,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatBytes, formatSpeed } from "#/shared/lib/format";
import { trpc } from "#/shared/lib/trpc";

import { formatBucket, formatDay, formatMoment, formatNumber } from "./format";
import { timezone } from "./period";
import {
	CompactEmpty,
	QueryState,
	type StatIcon,
	StatsGroup,
	StatTile,
} from "./stats-parts";
import type { LibraryReport, RecordsReport } from "./types";

type RecordTile = {
	icon: StatIcon;
	label: string;
	value: string;
	hint: string;
};

/** Only what actually happened: a record without data has no tile. */
function useRecordTiles(
	records: RecordsReport,
	library: LibraryReport | undefined,
): RecordTile[] {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const tiles: RecordTile[] = [];

	function addDated(
		key:
			| "bestUploadDay"
			| "bestDownloadDay"
			| "peakUploadSpeed"
			| "peakDownloadSpeed",
		icon: StatIcon,
		format: (value: number) => string,
	) {
		const record = records[key];
		if (record) {
			tiles.push({
				icon,
				label: t(`records.${key}`),
				value: format(record.value),
				hint: formatDay(record.date, bcp47),
			});
		}
	}

	addDated("bestUploadDay", CalendarArrowUp, formatBytes);
	addDated("bestDownloadDay", CalendarArrowDown, formatBytes);
	addDated("peakUploadSpeed", Rocket, formatSpeed);
	addDated("peakDownloadSpeed", Gauge, formatSpeed);

	const { uploadStreak, uploadedInFilms } = records;
	if (uploadStreak && uploadStreak.days > 1) {
		tiles.push({
			icon: Flame,
			label: t("records.streak"),
			value: t("records.days", { count: uploadStreak.days }),
			hint: formatBucket(
				{ start: uploadStreak.from, end: uploadStreak.to },
				bcp47,
			),
		});
	}
	if (uploadedInFilms && uploadedInFilms.count > 0) {
		tiles.push({
			icon: Clapperboard,
			label: t("records.inFilms"),
			value: t("records.films", {
				count: uploadedInFilms.count,
				formatted: formatNumber(uploadedInFilms.count, bcp47),
			}),
			hint: t("records.inFilmsHint", {
				size: formatBytes(uploadedInFilms.filmBytes),
			}),
		});
	}
	if (library?.rare.rarest) {
		const { count, rarest } = library.rare;
		tiles.push({
			icon: Gem,
			label: t("records.rare"),
			value: t("records.torrents", {
				count,
				formatted: formatNumber(count, bcp47),
			}),
			hint: t("records.rareHint", {
				name: rarest.name,
				count: rarest.seeds,
				date: formatMoment(rarest.seenAt, bcp47),
			}),
		});
	}
	if (library && library.catalog.count > 0) {
		tiles.push({
			icon: Library,
			label: t("records.catalog"),
			value: t("records.torrents", {
				count: library.catalog.count,
				formatted: formatNumber(library.catalog.count, bcp47),
			}),
			hint: t("records.catalogHint", {
				size: formatBytes(library.catalog.sizeBytes),
			}),
		});
	}
	return tiles;
}

function RecordTiles({ records }: { records: RecordsReport }) {
	const { t } = useTranslation("stats");
	const library = useQuery(trpc.stats.library.queryOptions());
	const tiles = useRecordTiles(records, library.data);

	if (tiles.length === 0) {
		return <CompactEmpty>{t("records.empty")}</CompactEmpty>;
	}
	return (
		<Grid columns={{ minWidth: 150, max: 4 }} gap={3} width="100%">
			{tiles.map((tile) => (
				<StatTile
					hints={[tile.hint]}
					icon={tile.icon}
					key={tile.label}
					label={tile.label}
					value={tile.value}
				/>
			))}
		</Grid>
	);
}

export function RecordsSection() {
	const { t } = useTranslation("stats");
	const query = useQuery(trpc.stats.records.queryOptions({ timezone }));
	return (
		<StatsGroup caption={t("records.caption")} title={t("records.title")}>
			<QueryState query={query}>
				{(records) => <RecordTiles records={records} />}
			</QueryState>
		</StatsGroup>
	);
}
