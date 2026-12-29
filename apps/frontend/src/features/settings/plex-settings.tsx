"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Grid } from "@astryxdesign/core/Grid";
import { Link } from "@astryxdesign/core/Link";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Switch, type SwitchProps } from "@astryxdesign/core/Switch";
import { TextInput } from "@astryxdesign/core/TextInput";
import type { AppRouter } from "@brotracker/backend/appRouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";

import { trpc } from "#/shared/lib/trpc";

import { ConnectionPanel } from "./connection-panel";
import { PlexAccount } from "./plex-account";
import { SaveBar } from "./save-bar";
import { RouterLinks } from "./settings-link";
import { SettingsGroup, SettingsPage, SettingsPending } from "./settings-page";
import { usePlexStatus } from "./use-provider-status";
import { useSettingsDraft } from "./use-settings-draft";

type PlexData = inferRouterOutputs<AppRouter>["plex"]["settings"]["get"];
type CleanupMode = PlexData["cleanup"]["mode"];

const CLEANUP_MODES: readonly CleanupMode[] = ["off", "suggest", "auto"];

function toDraft({ isSignedIn: _, ...options }: PlexData) {
	return options;
}

function isServerUrl(value: string): boolean {
	return value.trim() === "" || /^https?:\/\/[^/\s]+/.test(value.trim());
}

function Option(
	props: Pick<
		SwitchProps,
		"label" | "description" | "value" | "onChange" | "isDisabled"
	>,
) {
	return (
		<Switch
			{...props}
			labelPosition="start"
			labelSpacing="spread"
			width="100%"
		/>
	);
}

export function PlexSettings() {
	const { t } = useTranslation("settings");
	const queryClient = useQueryClient();
	const settingsQuery = useQuery(trpc.plex.settings.get.queryOptions());
	const { status, connection } = usePlexStatus();
	const { draft, isDirty, update, reset } = useSettingsDraft(
		settingsQuery.data,
		toDraft,
	);

	const saveMutation = useMutation({
		...trpc.plex.settings.set.mutationOptions(),
		onSuccess: async (data) => {
			queryClient.setQueryData(trpc.plex.settings.get.queryKey(), data);
			reset();
			connection.clear();
			await queryClient.invalidateQueries({ queryKey: trpc.plex.pathKey() });
		},
	});

	const page = {
		title: t("sections.plex"),
		description: t("plex.description"),
	};

	if (!draft || !settingsQuery.data || settingsQuery.isError) {
		return (
			<SettingsPage {...page}>
				<SettingsPending
					error={settingsQuery.error}
					errorTitle={t("plex.loadFailed")}
				/>
			</SettingsPage>
		);
	}

	const { isSignedIn, serverUrl } = settingsQuery.data;
	const hasValidUrl = isServerUrl(draft.serverUrl);
	const { cleanup } = draft;
	const updateCleanup = (change: Partial<typeof cleanup>) =>
		update({ cleanup: { ...cleanup, ...change } });

	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (hasValidUrl) saveMutation.mutate(draft);
	};

	return (
		<form className="h-full" onSubmit={onSubmit}>
			<SettingsPage
				{...page}
				aside={
					<ConnectionPanel
						status={status}
						connection={connection}
						canCheck={isSignedIn && serverUrl !== ""}
						cannotCheckReason={t("plex.needsSignIn")}
						isBusy={saveMutation.isPending}
						isDirty={isDirty}
					/>
				}
				footer={
					<SaveBar
						isDirty={isDirty}
						canSave={hasValidUrl}
						blockedReason={t("plex.serverUrlInvalid")}
						isBusy={connection.isChecking}
						save={saveMutation}
						onDiscard={reset}
					/>
				}
			>
				<SettingsGroup
					title={t("plex.account.title")}
					description={t("plex.account.description")}
				>
					<PlexAccount
						isLocked={isDirty}
						isSignedIn={isSignedIn}
						onChanged={connection.clear}
					/>
					{isSignedIn && serverUrl === "" ? (
						<Banner status="warning" title={t("plex.serverNotFound")} />
					) : null}
					<TextInput
						description={t("plex.serverUrlDescription")}
						label={t("plex.serverUrl")}
						onChange={(value) => update({ serverUrl: value })}
						placeholder="http://192.168.1.10:32400"
						status={
							hasValidUrl
								? undefined
								: { type: "error", message: t("plex.serverUrlInvalid") }
						}
						value={draft.serverUrl}
						width="100%"
					/>
				</SettingsGroup>
				<SettingsGroup
					title={t("plex.deletions.title")}
					description={t("plex.deletions.description")}
				>
					<Option
						label={t("plex.deletions.follow")}
						description={t("plex.deletions.followDescription")}
						value={draft.followDeletions}
						onChange={(followDeletions) => update({ followDeletions })}
					/>
				</SettingsGroup>
				<SettingsGroup
					title={t("plex.cleanup.title")}
					description={t("plex.cleanup.description")}
				>
					<RadioList
						isDisabled={!isSignedIn}
						label={t("plex.cleanup.mode")}
						onChange={(mode: string) =>
							updateCleanup({ mode: mode as CleanupMode })
						}
						value={cleanup.mode}
						width="100%"
					>
						{CLEANUP_MODES.map((mode) => (
							<RadioListItem
								description={t(`plex.cleanup.modes.${mode}.description`)}
								key={mode}
								label={t(`plex.cleanup.modes.${mode}.label`)}
								value={mode}
							/>
						))}
					</RadioList>
					{cleanup.mode === "off" ? null : (
						<>
							<Grid columns={{ minWidth: 140, max: 2 }} gap={3}>
								<NumberInput
									isIntegerOnly
									isWheelEnabled={false}
									label={t("plex.cleanup.minFree")}
									max={100_000}
									min={1}
									onChange={(minFreeGb) => updateCleanup({ minFreeGb })}
									step={50}
									units={t("plex.cleanup.gb")}
									value={cleanup.minFreeGb}
									width="100%"
								/>
								<NumberInput
									isIntegerOnly
									isWheelEnabled={false}
									label={t("plex.cleanup.after")}
									max={365}
									min={1}
									onChange={(afterDays) => updateCleanup({ afterDays })}
									units={t("plex.cleanup.days")}
									value={cleanup.afterDays}
									width="100%"
								/>
							</Grid>
							{isSignedIn && !isDirty ? (
								<RouterLinks>
									<Link href="/torrents/cleanup">{t("plex.cleanup.open")}</Link>
								</RouterLinks>
							) : null}
						</>
					)}
				</SettingsGroup>
				<SettingsGroup
					title={t("plex.imports.title")}
					description={t("plex.imports.description")}
				>
					<Option
						isDisabled={!isSignedIn}
						label={t("plex.imports.watchlist")}
						description={t("plex.imports.watchlistDescription")}
						value={draft.importWatchlist}
						onChange={(importWatchlist) => update({ importWatchlist })}
					/>
					<Option
						isDisabled={!isSignedIn}
						label={t("plex.imports.nextSeason")}
						description={t("plex.imports.nextSeasonDescription")}
						value={draft.nextSeason}
						onChange={(nextSeason) => update({ nextSeason })}
					/>
				</SettingsGroup>
				<SettingsGroup
					title={t("plex.button.title")}
					description={t("plex.button.description")}
				>
					<Option
						isDisabled={!isSignedIn}
						label={t("plex.button.show")}
						value={draft.watchButton}
						onChange={(watchButton) => update({ watchButton })}
					/>
				</SettingsGroup>
			</SettingsPage>
		</form>
	);
}
