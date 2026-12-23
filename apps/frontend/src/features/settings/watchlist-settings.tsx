"use client";

import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import {
	SegmentedControl,
	SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { VStack } from "@astryxdesign/core/Stack";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import type { AppRouter } from "@brotracker/backend/appRouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { Clock, Mic, MonitorPlay, Sun, VideoOff } from "lucide-react";
import type { FormEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { trpc } from "#/shared/lib/trpc";

import { SaveBar } from "./save-bar";
import {
	SettingsGroup,
	SettingsPage,
	SettingsPanel,
	SettingsPending,
} from "./settings-page";
import { useSettingsDraft } from "./use-settings-draft";

type WatchlistDraft =
	inferRouterOutputs<AppRouter>["settings"]["watchlist"]["get"];
type CheckIntervalHours = WatchlistDraft["checkIntervalHours"];
type MinResolution = WatchlistDraft["minResolution"];

const CHECK_INTERVAL_HOURS: readonly CheckIntervalHours[] = [
	1, 2, 4, 6, 12, 24,
];
const MIN_RESOLUTIONS: readonly MinResolution[] = ["720p", "1080p", "4K"];

function LabelledChoice({
	label,
	children,
}: {
	label: string;
	children: ReactNode;
}) {
	return (
		<VStack gap={1} width="100%">
			{/* The control itself carries the label for screen readers. */}
			<Text aria-hidden type="label">
				{label}
			</Text>
			{children}
		</VStack>
	);
}

/** The rules in the form, said in words. */
function RulesSummary({ draft }: { draft: WatchlistDraft }) {
	const { t } = useTranslation("settings");
	const lines = [
		{
			icon: Clock,
			text: t("watchlist.summary.interval", {
				hours: t("watchlist.hours", { count: draft.checkIntervalHours }),
			}),
		},
		{
			icon: MonitorPlay,
			text: t("watchlist.summary.resolution", {
				resolution: draft.minResolution,
			}),
		},
		{
			icon: Sun,
			text: t(
				draft.hdrOnly
					? "watchlist.summary.hdrOnly"
					: "watchlist.summary.hdrAny",
			),
		},
		{
			icon: Mic,
			text: t(
				draft.requireRussianVoice
					? "watchlist.summary.voiceRequired"
					: "watchlist.summary.voiceAny",
			),
		},
		{ icon: VideoOff, text: t("watchlist.summary.camrip") },
	];

	return (
		<SettingsPanel title={t("watchlist.summary.title")}>
			<List density="compact" edge="flush">
				{lines.map((line) => (
					<ListItem
						key={line.text}
						label={<Text>{line.text}</Text>}
						startContent={<Icon icon={line.icon} size="sm" color="secondary" />}
					/>
				))}
			</List>
		</SettingsPanel>
	);
}

export function WatchlistSettings() {
	const { t } = useTranslation("settings");
	const queryClient = useQueryClient();
	const settingsQuery = useQuery(trpc.settings.watchlist.get.queryOptions());
	const { draft, isDirty, update, reset } = useSettingsDraft(
		settingsQuery.data,
		(data: WatchlistDraft) => data,
	);

	const saveMutation = useMutation({
		...trpc.settings.watchlist.set.mutationOptions(),
		onSuccess: async (data) => {
			const queryKey = trpc.settings.watchlist.get.queryKey();
			queryClient.setQueryData(queryKey, data);
			reset();
			await queryClient.invalidateQueries({ queryKey });
		},
	});

	const page = {
		title: t("sections.watchlist"),
		description: t("watchlist.description"),
	};

	if (!draft || settingsQuery.isError) {
		return (
			<SettingsPage {...page}>
				<SettingsPending
					error={settingsQuery.error}
					errorTitle={t("watchlist.loadFailed")}
				/>
			</SettingsPage>
		);
	}

	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		saveMutation.mutate(draft);
	};

	return (
		<form className="h-full" onSubmit={onSubmit}>
			<SettingsPage
				{...page}
				aside={<RulesSummary draft={draft} />}
				footer={
					<SaveBar
						isDirty={isDirty}
						canSave
						save={saveMutation}
						onDiscard={reset}
					/>
				}
			>
				<SettingsGroup
					title={t("watchlist.scheduleTitle")}
					description={t("watchlist.scheduleDescription")}
				>
					<LabelledChoice label={t("watchlist.interval")}>
						<SegmentedControl
							label={t("watchlist.interval")}
							layout="fill"
							value={String(draft.checkIntervalHours)}
							onChange={(value) =>
								update({
									checkIntervalHours: Number(value) as CheckIntervalHours,
								})
							}
						>
							{CHECK_INTERVAL_HOURS.map((hours) => (
								<SegmentedControlItem
									key={hours}
									value={String(hours)}
									label={String(hours)}
								/>
							))}
						</SegmentedControl>
					</LabelledChoice>
				</SettingsGroup>
				<SettingsGroup
					title={t("watchlist.rulesTitle")}
					description={t("watchlist.rulesDescription")}
				>
					<LabelledChoice label={t("watchlist.minResolution")}>
						<SegmentedControl
							label={t("watchlist.minResolution")}
							layout="fill"
							value={draft.minResolution}
							onChange={(value) =>
								update({ minResolution: value as MinResolution })
							}
						>
							{MIN_RESOLUTIONS.map((resolution) => (
								<SegmentedControlItem
									key={resolution}
									value={resolution}
									label={resolution}
								/>
							))}
						</SegmentedControl>
					</LabelledChoice>
					<Switch
						label={t("watchlist.hdrOnly")}
						description={t("watchlist.hdrOnlyDescription")}
						value={draft.hdrOnly}
						onChange={(hdrOnly) => update({ hdrOnly })}
						labelPosition="start"
						labelSpacing="spread"
						width="100%"
					/>
					<Switch
						label={t("watchlist.requireVoice")}
						description={t("watchlist.requireVoiceDescription")}
						value={draft.requireRussianVoice}
						onChange={(requireRussianVoice) => update({ requireRussianVoice })}
						labelPosition="start"
						labelSpacing="spread"
						width="100%"
					/>
				</SettingsGroup>
			</SettingsPage>
		</form>
	);
}
