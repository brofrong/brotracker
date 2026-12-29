"use client";

import { HStack } from "@astryxdesign/core/Stack";
import { useTranslation } from "react-i18next";

import { ConnectionDot } from "./connection-status-label";
import { type TrackerEntry, TRACKERS } from "./tracker-registry";
import {
	usePlexStatus,
	useTmdbStatus,
	useTrackerStatus,
} from "./use-provider-status";

function TrackerDot({ tracker }: { tracker: TrackerEntry }) {
	const { t } = useTranslation("settings");
	const { status } = useTrackerStatus(tracker);
	return <ConnectionDot status={status} name={t(`${tracker.id}.title`)} />;
}

export function TrackersNavStatus() {
	return (
		<HStack gap={1} vAlign="center">
			{TRACKERS.map((tracker) => (
				<TrackerDot key={tracker.id} tracker={tracker} />
			))}
		</HStack>
	);
}

export function TmdbNavStatus() {
	const { status } = useTmdbStatus();
	return <ConnectionDot status={status} name="TMDB" />;
}

/** Plex is optional: until somebody signs in there is nothing to warn about. */
export function PlexNavStatus() {
	const { status } = usePlexStatus();
	return status === "notConfigured" ? null : (
		<ConnectionDot status={status} name="Plex" />
	);
}
