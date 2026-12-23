"use client";

import { Link } from "@astryxdesign/core/Link";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { KINOZAL_MIRRORS } from "@brotracker/rutracker-ts/tracker/search-engine/kinozal/constants";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";

import { ConnectionPanel } from "./connection-panel";
import { SaveBar } from "./save-bar";
import { RouterLinks } from "./settings-link";
import { SettingsGroup, SettingsPage, SettingsPending } from "./settings-page";
import { ProxyInput, proxyToSave, SecretInput } from "./settings-shared";
import {
	type TrackerEntry,
	trackerSettingsApi,
	type TrackerSettingsData,
} from "./tracker-registry";
import { useTrackerStatus } from "./use-provider-status";
import { useSettingsCompact } from "./use-settings-compact";
import { useSettingsDraft } from "./use-settings-draft";

function toDraft(data: TrackerSettingsData) {
	return {
		login: data.login ?? "",
		password: data.password ?? "",
		proxyUrl: data.proxyUrl ?? "",
		enabled: data.enabled,
		autoHost: data.autoHost ?? true,
		host: data.host ?? "",
	};
}

export function TrackersBackLink() {
	const { t } = useTranslation("settings");
	return (
		<RouterLinks>
			<Text>
				<Link color="secondary" href="/settings/trackers">
					<ChevronLeft aria-hidden className="-ms-1 inline" size={16} />
					{t("trackers.back")}
				</Link>
			</Text>
		</RouterLinks>
	);
}

export function TrackerForm({ tracker }: { tracker: TrackerEntry }) {
	const { t } = useTranslation(["settings", "common"]);
	const queryClient = useQueryClient();
	const isCompact = useSettingsCompact();
	const api = trackerSettingsApi(tracker.id);
	const settingsQuery = useQuery<TrackerSettingsData>(api.queryOptions());
	const { status, connection } = useTrackerStatus(tracker);
	const { draft, isDirty, update, reset } = useSettingsDraft(
		settingsQuery.data,
		toDraft,
	);

	const saveMutation = useMutation({
		...api.saveOptions(),
		onSuccess: async (data) => {
			const queryKey = api.queryKey();
			queryClient.setQueryData(queryKey, data);
			reset();
			connection.clear();
			await queryClient.invalidateQueries({ queryKey });
		},
	});

	const page = {
		title: t(`${tracker.id}.title`),
		description: t(`${tracker.id}.description`),
		// On a narrow screen the settings frame has its own back bar.
		backLink: isCompact ? undefined : <TrackersBackLink />,
	};

	if (!draft || settingsQuery.isError) {
		return (
			<SettingsPage {...page}>
				<SettingsPending
					error={settingsQuery.error}
					errorTitle={t(`${tracker.id}.loadFailed`)}
				/>
			</SettingsPage>
		);
	}

	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		saveMutation.mutate({
			proxyUrl: proxyToSave(draft.proxyUrl),
			enabled: draft.enabled,
			...(tracker.credentials
				? { login: draft.login.trim(), password: draft.password }
				: {}),
			...(tracker.mirrors
				? { autoHost: draft.autoHost, host: draft.host || null }
				: {}),
		});
	};

	const canCheck = tracker.credentials
		? Boolean(settingsQuery.data?.password)
		: true;
	const canSave = tracker.credentials
		? Boolean(draft.login.trim()) && Boolean(draft.password.trim())
		: true;

	return (
		<form className="h-full" onSubmit={onSubmit}>
			<SettingsPage
				{...page}
				aside={
					<ConnectionPanel
						status={status}
						connection={connection}
						canCheck={canCheck}
						cannotCheckReason={t("connection.needsCredentials")}
						isBusy={saveMutation.isPending}
						isDirty={isDirty}
					/>
				}
				footer={
					<SaveBar
						isDirty={isDirty}
						canSave={canSave}
						blockedReason={t("trackers.missingCredentials")}
						isBusy={connection.isChecking}
						save={saveMutation}
						onDiscard={reset}
					/>
				}
			>
				<SettingsGroup
					title={t("trackers.accessTitle")}
					description={t(
						tracker.credentials
							? "trackers.accessDescription"
							: "trackers.accessDescriptionPublic",
					)}
				>
					<Switch
						label={t("enabled")}
						description={t(`${tracker.id}.enabledDescription`)}
						value={draft.enabled}
						onChange={(enabled) => update({ enabled })}
						width="100%"
						labelPosition="start"
						labelSpacing="spread"
					/>
					{tracker.credentials ? (
						<>
							<TextInput
								label={t(`${tracker.id}.login`)}
								value={draft.login}
								onChange={(login) => update({ login })}
								isRequired
								width="100%"
							/>
							<SecretInput
								label={t(`${tracker.id}.password`)}
								value={draft.password}
								onChange={(password) => update({ password })}
								isRequired
								revealLabel={t("showPassword", { ns: "common" })}
								hideLabel={t("hidePassword", { ns: "common" })}
							/>
						</>
					) : null}
				</SettingsGroup>
				<SettingsGroup
					title={t("network.title")}
					description={t("network.description")}
				>
					<ProxyInput
						value={draft.proxyUrl}
						onChange={(proxyUrl) => update({ proxyUrl })}
					/>
					{tracker.mirrors ? (
						<>
							<Switch
								label={t("kinozal.autoHost")}
								description={t("kinozal.autoHostDescription")}
								value={draft.autoHost}
								onChange={(autoHost) => update({ autoHost })}
								width="100%"
								labelPosition="start"
								labelSpacing="spread"
							/>
							<Selector
								presentation="adaptive"
								label={t("kinozal.host")}
								options={KINOZAL_MIRRORS.map((mirror) => ({
									value: mirror.url,
									label: mirror.label,
								}))}
								value={draft.host}
								onChange={(host) => update({ host })}
								isDisabled={draft.autoHost}
								disabledMessage={t("kinozal.hostDisabled")}
								placeholder={t("kinozal.hostPlaceholder")}
								description={t("kinozal.hostDescription")}
								width="100%"
							/>
						</>
					) : null}
				</SettingsGroup>
			</SettingsPage>
		</form>
	);
}
