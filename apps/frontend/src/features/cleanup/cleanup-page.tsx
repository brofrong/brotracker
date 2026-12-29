"use client";

import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { List, ListItem } from "@astryxdesign/core/List";
import { Section } from "@astryxdesign/core/Section";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
	Clapperboard,
	Pin,
	PinOff,
	SlidersHorizontal,
	Trash2,
	Tv,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatBytes } from "#/shared/lib/format";
import { plexErrorCode, plexErrorText } from "#/shared/lib/plex-error";
import { formatRelativeTime } from "#/shared/lib/relative-time";
import { trpc } from "#/shared/lib/trpc";
import { BackButton } from "#/shared/ui/back-button";

import {
	type CleanupItem,
	type CleanupOverview,
	groupCleanup,
	seasonRanges,
	totalBytes,
} from "./cleanup-view";

type RowActions = {
	isBusy: boolean;
	onKeep: (item: CleanupItem, isKept: boolean) => void;
	onRemove: (items: CleanupItem[]) => void;
};

/** What everybody has watched, and what of it goes when the disk is short. */
export function CleanupPage() {
	const { t } = useTranslation("cleanup");
	const query = useQuery(trpc.plex.cleanup.list.queryOptions());
	const toast = useToast();
	const queryClient = useQueryClient();
	const [removing, setRemoving] = useState<CleanupItem[]>([]);

	const callbacks = {
		onError: (error: { message: string }) => {
			toast({ type: "error", body: plexErrorText(error.message, t) });
		},
		onSettled: () =>
			queryClient.invalidateQueries({
				queryKey: trpc.plex.cleanup.pathKey(),
			}),
	};
	const setKept = useMutation({
		...trpc.plex.cleanup.setKept.mutationOptions(),
		...callbacks,
	});
	const remove = useMutation({
		...trpc.plex.cleanup.remove.mutationOptions(),
		...callbacks,
		onSuccess: ({ bytes }) => {
			toast({ body: t("removed", { size: formatBytes(bytes) }) });
		},
	});

	const actions: RowActions = {
		isBusy: setKept.isPending || remove.isPending,
		onKeep: ({ hash }, isKept) => setKept.mutate({ hash, isKept }),
		onRemove: setRemoving,
	};
	const overview = query.data;

	return (
		<Section padding={4} variant="transparent">
			<VStack gap={6} width="100%">
				<PageHeader overview={overview} />
				{query.isLoading ? <Spinner label={t("loading")} /> : null}
				{query.isError && !overview ? (
					<Failed
						message={query.error.message}
						onRetry={() => void query.refetch()}
					/>
				) : null}
				{overview ? <Lists actions={actions} overview={overview} /> : null}
			</VStack>
			<AlertDialog
				actionLabel={t("dialog.action")}
				cancelLabel={t("dialog.cancel")}
				description={[
					removing.length > 1
						? `${removing.map(({ title }) => title).join(", ")}.`
						: null,
					t("dialog.description", { size: formatBytes(totalBytes(removing)) }),
					removing.some(({ isUnfinished }) => isUnfinished)
						? t("dialog.unfinished")
						: null,
				]
					.filter((part) => part !== null)
					.join(" ")}
				isOpen={removing.length > 0}
				onAction={() => {
					remove.mutate({ hashes: removing.map(({ hash }) => hash) });
					setRemoving([]);
				}}
				onOpenChange={(isOpen) => {
					if (!isOpen) setRemoving([]);
				}}
				title={
					removing.length === 1
						? t("dialog.title", { name: removing[0]?.title })
						: t("dialog.titleMany", { count: removing.length })
				}
			/>
		</Section>
	);
}

function SettingsButton({ label }: { label: string }) {
	const navigate = useNavigate();
	return (
		<Button
			icon={<Icon icon={SlidersHorizontal} size="sm" />}
			label={label}
			onClick={() => void navigate({ to: "/settings/plex" })}
			size="sm"
			variant="secondary"
		/>
	);
}

function PageHeader({ overview }: { overview: CleanupOverview | undefined }) {
	const { t } = useTranslation("cleanup");
	return (
		<VStack gap={2} width="100%">
			<BackButton />
			<HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
				<Heading level={1}>{t("heading")}</Heading>
				<SettingsButton label={t("settings")} />
			</HStack>
			{overview ? (
				<Text color="secondary" display="block" type="body">
					{[
						overview.freeBytes === null
							? t("space.unknown")
							: t("space.free", { size: formatBytes(overview.freeBytes) }),
						t(`mode.${overview.mode}`, {
							size: formatBytes(overview.minFreeBytes),
						}),
					].join(" · ")}
				</Text>
			) : null}
		</VStack>
	);
}

function Failed({
	message,
	onRetry,
}: {
	message: string;
	onRetry: () => void;
}) {
	const { t } = useTranslation("cleanup");
	const code = plexErrorCode(message);
	const isSetup = code !== null && code !== "plex_unavailable";
	return (
		<EmptyState
			actions={
				isSetup ? (
					<SettingsButton label={t("settings")} />
				) : (
					<Button label={t("retry")} onClick={onRetry} variant="secondary" />
				)
			}
			description={plexErrorText(message, t)}
			title={t("loadFailed")}
		/>
	);
}

function Lists({
	overview,
	actions,
}: {
	overview: CleanupOverview;
	actions: RowActions;
}) {
	const { t } = useTranslation("cleanup");
	const { next, ready, early, kept, stillMissing } = groupCleanup(overview);
	const nextHints = [
		stillMissing > 0
			? t("next.notEnough", { size: formatBytes(stillMissing) })
			: t("next.enough"),
		overview.mode === "auto" ? t("next.auto") : null,
	];

	if (overview.items.length === 0) {
		return <EmptyState description={t("emptyHint")} title={t("empty")} />;
	}
	return (
		<VStack gap={4} width="100%">
			<Group
				actions={actions}
				headerEnd={
					<Button
						icon={<Icon icon={Trash2} size="sm" />}
						isDisabled={actions.isBusy}
						label={t("removeAll", { size: formatBytes(totalBytes(next)) })}
						onClick={() => actions.onRemove(next)}
						size="sm"
						variant="secondary"
					/>
				}
				hint={nextHints.filter((hint) => hint !== null).join(" ")}
				items={next}
				title={t("next.title")}
			/>
			<Group
				actions={actions}
				hint={t("ready.hint")}
				items={ready}
				title={t("ready.title")}
			/>
			<Group
				actions={actions}
				hint={t("early.hint")}
				items={early}
				title={t("early.title")}
			/>
			<Group
				actions={actions}
				hint={t("kept.hint")}
				items={kept}
				title={t("kept.title")}
			/>
		</VStack>
	);
}

function Group({
	title,
	hint,
	headerEnd,
	items,
	actions,
}: {
	title: string;
	hint: string;
	headerEnd?: ReactNode;
	items: CleanupItem[];
	actions: RowActions;
}) {
	if (items.length === 0) return null;
	return (
		<Card elevation="low" padding={4} width="100%">
			<VStack gap={2} width="100%">
				<HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
					<StackItem size="fill">
						<VStack gap={0.5}>
							<Heading level={2}>{title}</Heading>
							<Text type="supporting">{hint}</Text>
						</VStack>
					</StackItem>
					{headerEnd}
				</HStack>
				<List hasDividers>
					{items.map((item) => (
						<Row actions={actions} item={item} key={item.hash} />
					))}
				</List>
			</VStack>
		</Card>
	);
}

function Row({ item, actions }: { item: CleanupItem; actions: RowActions }) {
	const { t } = useTranslation("cleanup");
	const { bcp47 } = useLocale();
	const now = new Date();
	const time = (at: number) =>
		formatRelativeTime(new Date(at).toISOString(), now, bcp47);
	const keepLabel = t(item.isKept ? "row.unkeep" : "row.keep");

	const facts = [
		item.year,
		item.seasons.length > 0
			? t("row.seasons", {
					count: item.seasons.length,
					seasons: seasonRanges(item.seasons),
				})
			: null,
		formatBytes(item.bytes),
		t("row.viewed", { time: time(item.lastActivityAt) }),
	];
	const wait =
		item.isReady || item.isKept
			? null
			: t(item.isUnfinished ? "row.unfinished" : "row.from", {
					time: time(item.availableAt),
				});

	return (
		<ListItem
			description={
				<VStack gap={0.5}>
					<Text hasTabularNumbers type="supporting">
						{facts.filter((fact) => fact !== null).join(" · ")}
					</Text>
					{wait ? <Text type="supporting">{wait}</Text> : null}
				</VStack>
			}
			endContent={
				<HStack gap={1} vAlign="center">
					<IconButton
						icon={<Icon icon={item.isKept ? PinOff : Pin} size="sm" />}
						isDisabled={actions.isBusy}
						label={`${keepLabel}: ${item.title}`}
						onClick={() => actions.onKeep(item, !item.isKept)}
						size="sm"
						tooltip={keepLabel}
						variant="ghost"
					/>
					<IconButton
						icon={<Icon color="error" icon={Trash2} size="sm" />}
						isDisabled={actions.isBusy}
						label={`${t("row.remove")}: ${item.title}`}
						onClick={() => actions.onRemove([item])}
						size="sm"
						tooltip={t("row.remove")}
						variant="ghost"
					/>
				</HStack>
			}
			label={
				<Text maxLines={2} type="inherit">
					{item.title}
				</Text>
			}
			startContent={
				<Icon
					color="secondary"
					icon={item.kind === "tv" ? Tv : Clapperboard}
					size="sm"
				/>
			}
		/>
	);
}
