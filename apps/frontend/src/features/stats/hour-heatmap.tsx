"use client";

import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import {
	type KeyboardEvent,
	type PointerEvent,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatSpeed } from "#/shared/lib/format";

import { heatLevel } from "./chart-data";
import { formatHour, formatWeekday } from "./format";
import { axisTick, ChartCard, chartColors, CompactEmpty } from "./stats-parts";
import type { HourCell } from "./types";

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const LABEL_WIDTH = 28;
const LABEL_HEIGHT = 20;
const ROW_HEIGHT = 22;
const GAP = 2;
const HEIGHT = WEEKDAYS.length * ROW_HEIGHT + LABEL_HEIGHT;
/** Opacity of the series color per level: one hue, stronger = busier. */
const LEVEL_OPACITY = [0, 0.2, 0.4, 0.6, 0.8, 1];

type Position = { weekday: number; hour: number };

function LevelSwatch({ color, level }: { color: string; level: number }) {
	return (
		<svg aria-hidden="true" height={12} width={12}>
			<rect
				fill={level === 0 ? chartColors.gap : color}
				fillOpacity={level === 0 ? 1 : LEVEL_OPACITY[level]}
				height={12}
				rx={3}
				width={12}
			/>
		</svg>
	);
}

/** Average speed by weekday and hour. Hours never recorded are outlined. */
export function HourHeatmap({
	title,
	cells,
	color,
	speedOf,
}: {
	title: string;
	cells: HourCell[];
	color: string;
	speedOf: (cell: HourCell) => number;
}) {
	const { t } = useTranslation("stats");
	const { bcp47 } = useLocale();
	const frame = useRef<HTMLDivElement>(null);
	const [width, setWidth] = useState(0);
	const [selected, setSelected] = useState<Position | null>(null);

	useLayoutEffect(() => {
		const element = frame.current;
		if (!element) return;
		setWidth(element.clientWidth);
		const observer = new ResizeObserver(() => setWidth(element.clientWidth));
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	const byPosition = new Map(
		cells.map((cell) => [cell.weekday * 24 + cell.hour, cell]),
	);
	const cellAt = ({ weekday, hour }: Position) =>
		byPosition.get(weekday * 24 + hour);
	const busiest = cells.reduce<HourCell | null>(
		(best, cell) => (speedOf(cell) > (best ? speedOf(best) : 0) ? cell : best),
		null,
	);
	const max = busiest ? speedOf(busiest) : 0;
	/** Where the arrow keys start from. */
	const focused = selected ?? busiest ?? { weekday: 1, hour: 0 };
	const columnWidth = Math.max(0, width - LABEL_WIDTH) / 24;

	function describe(position: Position): string {
		const cell = cellAt(position);
		return t("hours.cell", {
			weekday: formatWeekday(position.weekday, bcp47),
			hour: formatHour(position.hour),
			value: cell ? formatSpeed(speedOf(cell)) : t("noRecords"),
		});
	}

	function selectAt(event: PointerEvent<SVGSVGElement>) {
		const box = event.currentTarget.getBoundingClientRect();
		const hour = Math.floor(
			(event.clientX - box.left - LABEL_WIDTH) / columnWidth,
		);
		const row = Math.floor((event.clientY - box.top) / ROW_HEIGHT);
		setSelected(
			hour >= 0 && hour < 24 && row >= 0 && row < 7
				? { weekday: row + 1, hour }
				: null,
		);
	}

	function moveSelection(event: KeyboardEvent<SVGSVGElement>) {
		const step = {
			ArrowLeft: [0, -1],
			ArrowRight: [0, 1],
			ArrowUp: [-1, 0],
			ArrowDown: [1, 0],
		}[event.key];
		if (!step) return;
		event.preventDefault();
		setSelected({
			weekday: ((focused.weekday - 1 + (step[0] ?? 0) + 7) % 7) + 1,
			hour: (focused.hour + (step[1] ?? 0) + 24) % 24,
		});
	}

	const readout = selected
		? describe(selected)
		: busiest && t("hours.busiest", { cell: describe(busiest) });

	return (
		<ChartCard
			caption={readout || t("hours.caption")}
			legend={
				<HStack gap={1} vAlign="center">
					<Text type="supporting">{t("hours.less")}</Text>
					{LEVEL_OPACITY.map((opacity, level) => (
						<LevelSwatch color={color} key={opacity} level={level} />
					))}
					<Text type="supporting">{t("hours.more")}</Text>
				</HStack>
			}
			title={title}
		>
			{cells.length === 0 ? (
				<CompactEmpty>{t("hours.empty")}</CompactEmpty>
			) : (
				<VStack ref={frame} width="100%">
					<svg
						aria-label={title}
						aria-valuemax={7 * 24 - 1}
						aria-valuemin={0}
						aria-valuenow={(focused.weekday - 1) * 24 + focused.hour}
						aria-valuetext={describe(focused)}
						className="block touch-pan-y rounded-sm outline-none focus-visible:outline focus-visible:outline-accent"
						height={HEIGHT}
						onBlur={() => setSelected(null)}
						onKeyDown={moveSelection}
						onPointerDown={selectAt}
						onPointerLeave={(event) => {
							// A tap has no hover to leave: keep what it picked.
							if (event.pointerType === "mouse") setSelected(null);
						}}
						onPointerMove={selectAt}
						role="slider"
						tabIndex={0}
						width={width}
					>
						{WEEKDAYS.map((weekday, row) => (
							<text
								{...axisTick}
								dominantBaseline="central"
								key={weekday}
								x={0}
								y={row * ROW_HEIGHT + ROW_HEIGHT / 2}
							>
								{formatWeekday(weekday, bcp47)}
							</text>
						))}
						{HOURS.filter((hour) => hour % 6 === 0).map((hour) => (
							<text
								{...axisTick}
								key={hour}
								x={LABEL_WIDTH + hour * columnWidth}
								y={HEIGHT - 4}
							>
								{`${String(hour).padStart(2, "0")}:00`}
							</text>
						))}
						{WEEKDAYS.flatMap((weekday, row) =>
							HOURS.map((hour) => {
								const cell = cellAt({ weekday, hour });
								const level = cell ? heatLevel(speedOf(cell), max) : 0;
								const isSelected =
									selected?.weekday === weekday && selected.hour === hour;
								return (
									<rect
										fill={level > 0 ? color : cell ? chartColors.gap : "none"}
										fillOpacity={level > 0 ? LEVEL_OPACITY[level] : 1}
										height={ROW_HEIGHT - GAP - 1}
										key={`${weekday}-${hour}`}
										rx={3}
										stroke={
											isSelected
												? "var(--color-text-primary)"
												: cell
													? "none"
													: chartColors.grid
										}
										strokeWidth={isSelected ? 2 : 1}
										width={Math.max(0, columnWidth - GAP - 1)}
										x={LABEL_WIDTH + hour * columnWidth + 0.5}
										y={row * ROW_HEIGHT + 0.5}
									/>
								);
							}),
						)}
					</svg>
				</VStack>
			)}
		</ChartCard>
	);
}
