"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Grid } from "@astryxdesign/core/Grid";
import {
	MetadataList,
	MetadataListItem,
} from "@astryxdesign/core/MetadataList";
import { HStack } from "@astryxdesign/core/Stack";
import { PlugZap } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ConnectionSummary } from "./connection-panel";
import { RouterLinks } from "./settings-link";
import { SettingsPage, SettingsPanel } from "./settings-page";
import { useTrackerFailure } from "./tracker-diagnostics";
import {
	type TrackerEntry,
	TRACKERS,
	type TrackerSettingsData,
} from "./tracker-registry";
import { useTrackerStatus } from "./use-provider-status";

function TrackerFacts({
	tracker,
	data,
}: {
	tracker: TrackerEntry;
	data: TrackerSettingsData;
}) {
	const { t } = useTranslation("settings");
	return (
		<MetadataList>
			<MetadataListItem label={t("trackers.facts.login")}>
				{tracker.credentials
					? data.login || t("trackers.facts.loginNone")
					: t("trackers.facts.loginNotNeeded")}
			</MetadataListItem>
			{/* The address may hold a password, so it is never shown here. */}
			<MetadataListItem label={t("trackers.facts.proxy")}>
				{t(
					data.proxyUrl
						? "trackers.facts.proxySet"
						: "trackers.facts.proxyNone",
				)}
			</MetadataListItem>
			{tracker.mirrors ? (
				<MetadataListItem label={t("trackers.facts.mirror")}>
					{data.autoHost || !data.host
						? t("trackers.facts.mirrorAuto")
						: new URL(data.host).host}
				</MetadataListItem>
			) : null}
		</MetadataList>
	);
}

function TrackerCard({ tracker }: { tracker: TrackerEntry }) {
	const { t } = useTranslation(["settings", "common"]);
	const { data, status, connection } = useTrackerStatus(tracker);
	const failure = useTrackerFailure(connection.check);
	const canCheck =
		data !== undefined && (!tracker.credentials || Boolean(data.password));

	return (
		<SettingsPanel
			title={t(`${tracker.id}.title`)}
			description={t(`${tracker.id}.description`)}
			footer={
				<HStack gap={2} wrap="wrap">
					<Button
						href={`/settings/trackers/${tracker.id}`}
						label={t("trackers.setUp")}
						variant="secondary"
					/>
					<Button
						icon={<PlugZap size={16} />}
						isDisabled={!canCheck || connection.isChecking}
						isLoading={connection.isChecking}
						label={t("test", { ns: "common" })}
						onClick={connection.run}
						variant="ghost"
					/>
				</HStack>
			}
		>
			<ConnectionSummary status={status} check={connection.check} />
			{failure ? <Banner status="error" title={failure} /> : null}
			{data ? <TrackerFacts tracker={tracker} data={data} /> : null}
		</SettingsPanel>
	);
}

export function TrackersOverview() {
	const { t } = useTranslation("settings");

	return (
		<SettingsPage
			title={t("trackers.title")}
			description={t("trackers.description")}
		>
			<RouterLinks>
				<Grid columns={{ minWidth: 260, max: 3 }} gap={4}>
					{TRACKERS.map((tracker) => (
						<TrackerCard key={tracker.id} tracker={tracker} />
					))}
				</Grid>
			</RouterLinks>
		</SettingsPage>
	);
}
