"use client";

import { Grid } from "@astryxdesign/core/Grid";
import { useLayoutEffect, useRef, useState } from "react";

import { fullRows } from "#/shared/lib/full-rows";
import type { TitleStatuses } from "#/shared/lib/use-title-statuses";
import {
	TitleCard,
	type TitleCardData,
	TitleCardSkeleton,
} from "#/shared/ui/title-card";

const COLUMNS = { minWidth: 150, max: 8 };
const FIRST_LOAD_ROWS = 3;
const NEXT_PAGE_ROWS = 2;

/** Columns the grid has right now; 0 until it is measured. */
function useColumnCount() {
	const ref = useRef<HTMLDivElement>(null);
	const [columns, setColumns] = useState(0);
	useLayoutEffect(() => {
		const grid = ref.current;
		if (!grid) {
			return;
		}
		const measure = () =>
			setColumns(getComputedStyle(grid).gridTemplateColumns.split(" ").length);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(grid);
		return () => observer.disconnect();
	}, []);
	return { ref, columns };
}

/** Poster cards in full rows only, whatever the width of the screen. */
export function TitleGrid<T extends TitleCardData>({
	items,
	statuses,
	hasMore,
	isLoading = false,
	isLoadingMore = false,
	onOpen,
}: {
	items: readonly T[];
	statuses: TitleStatuses;
	/** The list goes on: an unfinished last row is held back. */
	hasMore: boolean;
	/** Nothing has been loaded yet. */
	isLoading?: boolean;
	isLoadingMore?: boolean;
	onOpen?: (item: T) => void;
}) {
	const { ref, columns } = useColumnCount();
	const shown = items.slice(0, fullRows(items.length, columns, hasMore));
	const skeletonRows = isLoading
		? FIRST_LOAD_ROWS
		: isLoadingMore
			? NEXT_PAGE_ROWS
			: 0;

	return (
		<Grid
			aria-busy={isLoading || isLoadingMore}
			columns={COLUMNS}
			gap={3}
			ref={ref}
			width="100%"
		>
			{shown.map((item) => (
				<TitleCard
					item={item}
					key={item.titleId}
					onOpen={onOpen && (() => onOpen(item))}
					status={statuses[item.titleId]}
					width="fill"
				/>
			))}
			{Array.from({ length: skeletonRows * columns }, (_, index) => (
				<TitleCardSkeleton index={index} key={index} width="fill" />
			))}
		</Grid>
	);
}
