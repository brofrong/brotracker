"use client";

import { useAnnounce } from "@astryxdesign/core/hooks";
import { usePopover } from "@astryxdesign/core/Popover";
import { useCombobox } from "@astryxdesign/core/Selector";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import type { AppRouter } from "@brotracker/backend/appRouter";
import { keepPreviousData, skipToken, useQuery } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { trpc } from "#/shared/lib/trpc";
import { useDebouncedValue } from "#/shared/lib/use-debounced-value";
import { TitlePoster } from "#/shared/ui/title-poster";
import { TitleRating } from "#/shared/ui/title-rating";

export type TitleSuggestion =
	inferRouterOutputs<AppRouter>["title"]["suggest"]["items"][number];

const DEBOUNCE_MS = 200;
const MIN_QUERY_LENGTH = 2;
const STALE_MS = 5 * 60_000;

export type TitleSuggestProps = {
	/** Text in the field; the caller owns it. */
	value: string;
	onChange: (value: string) => void;
	/** A suggestion was picked. The field's text is left as it was. */
	onSelect: (item: TitleSuggestion) => void;
	/** Enter with no suggestion active; gets the trimmed, non-empty text. */
	onSubmit: (query: string) => void;
	/** Accessible name of the field. */
	label?: string;
	placeholder?: string;
	size?: "sm" | "md" | "lg";
};

function SuggestionRow({ item }: { item: TitleSuggestion }) {
	const { t } = useTranslation("title");

	return (
		<>
			<VStack className="shrink-0 overflow-hidden rounded-sm" width={40}>
				<TitlePoster kind={item.kind} poster={item.poster} />
			</VStack>
			<StackItem className="min-w-0" size="fill">
				<VStack gap={0}>
					<Text maxLines={1} type="label">
						{item.name}
					</Text>
					{item.originalName ? (
						<Text color="secondary" maxLines={1} type="supporting">
							{item.originalName}
						</Text>
					) : null}
					<HStack gap={2} vAlign="center">
						{item.rating != null ? <TitleRating rating={item.rating} /> : null}
						<Text color="secondary" maxLines={1} type="supporting">
							{[
								item.kind === "films" ? t("card.film") : t("card.series"),
								item.year,
							]
								.filter(Boolean)
								.join(" · ")}
						</Text>
					</HStack>
				</VStack>
			</StackItem>
		</>
	);
}

/** Search field that suggests Titles from TMDB while the user types. */
export function TitleSuggest({
	value,
	onChange,
	onSelect,
	onSubmit,
	label,
	placeholder,
	size,
}: TitleSuggestProps) {
	const { t } = useTranslation("title");
	const listboxId = useId();
	const anchorRef = useRef<HTMLDivElement>(null);
	const announce = useAnnounce({ hasReplace: true });
	/** The user is typing or asked for the list; not "something is shown". */
	const [isOpen, setIsOpen] = useState(false);

	const text = value.trim();
	const query = useDebouncedValue(text, DEBOUNCE_MS);
	const isLongEnough = text.length >= MIN_QUERY_LENGTH;

	const suggestQuery = useQuery({
		...trpc.title.suggest.queryOptions(
			isOpen && isLongEnough && query.length >= MIN_QUERY_LENGTH
				? { query }
				: skipToken,
			// The request of a query the user has typed past is cancelled.
			{ trpc: { abortOnUnmount: true } },
		),
		placeholderData: keepPreviousData,
		staleTime: STALE_MS,
		refetchOnWindowFocus: false,
	});

	const items = useMemo(
		() => suggestQuery.data?.items ?? [],
		[suggestQuery.data],
	);
	const isSettled = query === text && !suggestQuery.isFetching;
	const message = suggestQuery.isError
		? t("suggest.failed")
		: suggestQuery.isSuccess && isSettled && items.length === 0
			? t("suggest.empty")
			: null;
	const isShown =
		isOpen && isLongEnough && (items.length > 0 || message !== null);

	const close = () => setIsOpen(false);
	const combobox = useCombobox({
		selectableItems: useMemo(
			() => items.map((item) => ({ value: item.titleId })),
			[items],
		),
		isOpen: isShown,
		onOpen: () => {
			if (!isLongEnough) {
				return false;
			}
			setIsOpen(true);
		},
		onClose: close,
		listboxId,
		onSelect: (titleId) => {
			const item = items.find((one) => one.titleId === titleId);
			if (item) {
				onSelect(item);
			}
		},
	});
	const { setHighlightedIndex, highlightedIndex } = combobox;

	const popover = usePopover({
		anchorRef,
		role: "none",
		hasAutoFocus: false,
		hasCloseButton: false,
		// Blur and Escape close it below; a press on the field must not.
		hasLightDismiss: false,
		hasEscapeDismiss: false,
		padding: 1,
	});
	const { show, hide } = popover;
	useEffect(() => {
		if (isShown) {
			show({ skipAutoFocus: true });
		} else {
			hide();
		}
	}, [isShown, show, hide]);

	useEffect(() => {
		if (isShown && isSettled) {
			announce(message ?? t("suggest.count", { count: items.length }));
		}
	}, [announce, isShown, isSettled, items.length, message, t]);

	useEffect(() => {
		if (isShown && highlightedIndex >= 0) {
			document
				.getElementById(combobox.getItemId(highlightedIndex))
				?.scrollIntoView({ block: "nearest" });
		}
	}, [combobox, highlightedIndex, isShown]);

	return (
		<VStack ref={anchorRef} width="100%">
			<TextInput
				{...combobox.getFieldProps({
					onKeyDown: (event) => {
						if (event.key === "Enter" && !event.nativeEvent.isComposing) {
							event.preventDefault();
							close();
							if (text) {
								onSubmit(text);
							}
						}
					},
				})}
				autoComplete="off"
				enterKeyHint="search"
				hasClear
				hasSpellCheck={false}
				isLabelHidden
				isLoading={isOpen && isLongEnough && !isSettled}
				label={label ?? t("suggest.label")}
				onBlur={() => {
					setHighlightedIndex(-1);
					close();
				}}
				onChange={(next) => {
					// Enter belongs to the text until the user moves into the list.
					setHighlightedIndex(-1);
					setIsOpen(true);
					onChange(next);
				}}
				placeholder={placeholder}
				size={size}
				startIcon="search"
				value={value}
				width="100%"
			/>
			{popover.render(
				items.length > 0 ? (
					<VStack
						{...combobox.getListboxProps()}
						aria-label={t("suggest.listLabel")}
						className="max-h-96 overflow-y-auto"
						width="100%"
					>
						{items.map((item, index) => (
							<HStack
								key={item.titleId}
								{...combobox.getOptionProps(index)}
								className={`cursor-pointer rounded-md ${
									index === highlightedIndex ? "bg-overlay-hover" : ""
								}`}
								gap={3}
								padding={1.5}
								vAlign="center"
							>
								<SuggestionRow item={item} />
							</HStack>
						))}
					</VStack>
				) : message ? (
					<VStack padding={3}>
						<Text color="secondary" type="supporting">
							{message}
						</Text>
					</VStack>
				) : null,
				{
					placement: "below",
					alignment: "start",
					offset: "var(--spacing-1)",
					className: "w-[anchor-size(width)]",
				},
			)}
		</VStack>
	);
}
