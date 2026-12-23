"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";

import { trpc } from "#/shared/lib/trpc";
import { TmdbAttribution } from "#/shared/ui/tmdb-attribution";

import { ConnectionPanel } from "./connection-panel";
import { SaveBar } from "./save-bar";
import {
	SettingsGroup,
	SettingsPage,
	SettingsPanel,
	SettingsPending,
} from "./settings-page";
import { ProxyInput, proxyToSave, SecretInput } from "./settings-shared";
import { useTmdbStatus } from "./use-provider-status";
import { useSettingsDraft } from "./use-settings-draft";

function toDraft(data: { apiKey: string; proxyUrl: string | null }) {
	return { apiKey: data.apiKey, proxyUrl: data.proxyUrl ?? "" };
}

export function MetadataSettings() {
	const { t } = useTranslation(["settings", "common"]);
	const queryClient = useQueryClient();
	const settingsQuery = useQuery(
		trpc.settings.providers.tmdb.get.queryOptions(),
	);
	const { status, connection } = useTmdbStatus();
	const { draft, isDirty, update, reset } = useSettingsDraft(
		settingsQuery.data,
		toDraft,
	);

	const saveMutation = useMutation({
		...trpc.settings.providers.tmdb.set.mutationOptions(),
		onSuccess: async (data) => {
			const queryKey = trpc.settings.providers.tmdb.get.queryKey();
			queryClient.setQueryData(queryKey, data);
			reset();
			connection.clear();
			await queryClient.invalidateQueries({ queryKey });
		},
	});

	const page = {
		title: t("sections.metadata"),
		description: t("tmdb.pageDescription"),
	};

	if (!draft || settingsQuery.isError) {
		return (
			<SettingsPage {...page}>
				<SettingsPending
					error={settingsQuery.error}
					errorTitle={t("tmdb.loadFailed")}
				/>
			</SettingsPage>
		);
	}

	const isConfigured = Boolean(settingsQuery.data?.isConfigured);

	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		saveMutation.mutate({
			apiKey: draft.apiKey,
			proxyUrl: proxyToSave(draft.proxyUrl),
		});
	};

	return (
		<form className="h-full" onSubmit={onSubmit}>
			<SettingsPage
				{...page}
				aside={
					<>
						<ConnectionPanel
							status={status}
							connection={connection}
							canCheck={isConfigured}
							cannotCheckReason={t("connection.needsKey")}
							isBusy={saveMutation.isPending}
							isDirty={isDirty}
						/>
						<SettingsPanel title={t("tmdb.aboutTitle")}>
							<TmdbAttribution />
						</SettingsPanel>
					</>
				}
				footer={
					<SaveBar
						isDirty={isDirty}
						canSave={Boolean(draft.apiKey.trim()) || isConfigured}
						blockedReason={t("tmdb.missingKey")}
						isBusy={connection.isChecking}
						save={saveMutation}
						onDiscard={reset}
					/>
				}
			>
				<SettingsGroup
					title={t("tmdb.title")}
					description={t("tmdb.description")}
				>
					<SecretInput
						label={t("tmdb.apiKey")}
						value={draft.apiKey}
						onChange={(apiKey) => update({ apiKey })}
						isRequired={!isConfigured}
						revealLabel={t("showKey", { ns: "common" })}
						hideLabel={t("hideKey", { ns: "common" })}
						placeholder={isConfigured ? t("tmdb.apiKeyLeaveBlank") : undefined}
					/>
				</SettingsGroup>
				<SettingsGroup
					title={t("network.title")}
					description={t("network.description")}
				>
					<ProxyInput
						value={draft.proxyUrl}
						onChange={(proxyUrl) => update({ proxyUrl })}
					/>
				</SettingsGroup>
			</SettingsPage>
		</form>
	);
}
