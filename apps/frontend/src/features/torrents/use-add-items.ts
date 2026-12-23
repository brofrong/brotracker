import { useQueries, useQuery } from "@tanstack/react-query";

import { renderSubfolder } from "#/shared/lib/subfolder-template";
import { bytesToBase64 } from "#/shared/lib/torrent-file";
import { trpc, trpcClient } from "#/shared/lib/trpc";
import type { TitleCardData } from "#/shared/ui/title-card";

import { quickSelect, type QuickSelectMode } from "./file-tree";
import { guessTitleQuery } from "./guess-title-query";

/** The backend refuses bigger `.torrent` files. */
export const MAX_TORRENT_FILE_BYTES = 10 * 1024 * 1024;

type AddSource = { kind: "file"; file: File } | { kind: "magnet"; uri: string };

/** One torrent being configured. Unset fields follow the defaults. */
export type AddItem = {
	key: string;
	source: AddSource;
	/** Unset follows the TMDB guess; null means the user chose no title. */
	title?: TitleCardData | null;
	/** Kind of the cleared title, so clearing does not move the preset default. */
	clearedKind?: TitleCardData["kind"];
	presetId?: string;
	/** Set once the user edits it; otherwise rendered from the preset template. */
	subfolder?: string;
	selection: { mode: QuickSelectMode } | { custom: ReadonlySet<number> };
	watch: boolean;
	added: boolean;
};

let nextKey = 0;

export function createAddItem(source: AddSource): AddItem {
	nextKey += 1;
	return {
		key: `add-${nextKey}`,
		source,
		selection: { mode: "noSamples" },
		watch: false,
		added: false,
	};
}

export async function toWireSource(source: AddSource) {
	if (source.kind === "magnet") {
		return source;
	}
	const bytes = new Uint8Array(await source.file.arrayBuffer());
	return { kind: "file" as const, base64: bytesToBase64(bytes) };
}

/** Each item with its preview, guessed Title and effective settings. */
export function useAddItems(items: readonly AddItem[]) {
	const downloadsQuery = useQuery(trpc.settings.downloads.get.queryOptions());
	const presets = downloadsQuery.data?.presets ?? [];

	const previews = useQueries({
		queries: items.map((item) => ({
			queryKey: ["engine", "preview", item.key],
			queryFn: async () => {
				if (
					item.source.kind === "file" &&
					item.source.file.size > MAX_TORRENT_FILE_BYTES
				) {
					throw new Error("torrent_file_too_large");
				}
				return trpcClient.engine.preview.mutate({
					source: await toWireSource(item.source),
				});
			},
			// One attempt per item. A failed query has no data, so it counts as
			// stale whatever `staleTime` says and would restart on tab focus.
			staleTime: Number.POSITIVE_INFINITY,
			gcTime: 0,
			refetchOnWindowFocus: false,
			refetchOnReconnect: false,
			refetchOnMount: false,
		})),
	});

	// Torrents of one release share a query, and useQueries wants each key once.
	const guessQueries = previews.map((preview) =>
		preview.data ? guessTitleQuery(preview.data.name) : "",
	);
	const uniqueQueries = [...new Set(guessQueries.filter(Boolean))];
	const guesses = useQueries({
		queries: uniqueQueries.map((query) =>
			trpc.title.search.queryOptions({ query, cursor: 1 }),
		),
	});

	const resolved = items.map((item, i) => {
		const preview = previews[i]?.data;
		const guessResult = guesses[uniqueQueries.indexOf(guessQueries[i] ?? "")];
		const guess = guessResult?.data?.items.find((found) =>
			found.titleId.startsWith("tmdb:"),
		);
		const title: TitleCardData | null =
			item.title === undefined ? (guess ?? null) : item.title;
		const presetKind = item.title === null ? item.clearedKind : title?.kind;
		const preset =
			presets.find((p) => p.id === item.presetId) ??
			presets.find((p) => p.kind === presetKind) ??
			presets.find((p) => p.kind === "other") ??
			presets[0];
		const name =
			preview?.name ??
			(item.source.kind === "file" ? item.source.file.name : item.source.uri);

		return {
			item,
			name,
			preview,
			error: previews[i]?.error ?? null,
			isPreviewLoading: previews[i]?.isLoading ?? true,
			isTitleLoading:
				item.title === undefined ? (guessResult?.isLoading ?? false) : false,
			title,
			preset,
			subfolder:
				item.subfolder ??
				(preset && preview
					? renderSubfolder(
							preset.subfolderTemplate,
							{ title: title?.name ?? null, year: title?.year ?? null },
							preview.name,
						)
					: ""),
			selected: !preview
				? new Set<number>()
				: "custom" in item.selection
					? item.selection.custom
					: quickSelect(preview.files, item.selection.mode),
		};
	});

	return { resolved, presets, presetsError: downloadsQuery.error };
}

export type ResolvedAddItem = ReturnType<
	typeof useAddItems
>["resolved"][number];

/** Free space on each preset's disk. */
export function useFreeSpace() {
	return useQuery(trpc.engine.freeSpaceByPreset.queryOptions()).data ?? [];
}
