"use client";

import { EmptyState } from "@astryxdesign/core/EmptyState";
import { useTranslation } from "react-i18next";

import { TrackerForm, TrackersBackLink } from "./tracker-form";
import { findTracker } from "./tracker-registry";

export function TrackerPage({ trackerId }: { trackerId: string }) {
	const { t } = useTranslation("settings");
	const tracker = findTracker(trackerId);

	if (!tracker) {
		return (
			<EmptyState
				title={t("trackers.notFoundTitle")}
				description={t("trackers.notFoundDescription")}
				actions={<TrackersBackLink />}
			/>
		);
	}

	return <TrackerForm key={tracker.id} tracker={tracker} />;
}
