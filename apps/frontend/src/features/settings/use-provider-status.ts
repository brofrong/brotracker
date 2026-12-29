"use client";

import { useQuery } from "@tanstack/react-query";

import { trpc } from "#/shared/lib/trpc";

import { connectionStatus, trackerSetup } from "./connection-status";
import {
	type TrackerEntry,
	trackerSettingsApi,
	type TrackerSettingsData,
} from "./tracker-registry";
import { useConnectionCheck } from "./use-connection-check";

export function useTrackerStatus(tracker: TrackerEntry) {
	const { data } = useQuery<TrackerSettingsData>(
		trackerSettingsApi(tracker.id).queryOptions(),
	);
	const connection = useConnectionCheck(tracker.id);
	return {
		data,
		connection,
		status: connectionStatus({
			setup: trackerSetup(tracker, data),
			check: connection.check,
			isChecking: connection.isChecking,
		}),
	};
}

export function useTmdbStatus() {
	const { data } = useQuery(trpc.settings.providers.tmdb.get.queryOptions());
	const connection = useConnectionCheck("tmdb");
	return {
		connection,
		status: connectionStatus({
			setup: data ? (data.isConfigured ? "ready" : "notConfigured") : null,
			check: connection.check,
			isChecking: connection.isChecking,
		}),
	};
}

export function usePlexStatus() {
	const { data } = useQuery(trpc.plex.settings.get.queryOptions());
	const connection = useConnectionCheck("plex");
	return {
		data,
		connection,
		status: connectionStatus({
			setup: data
				? data.isSignedIn && data.serverUrl !== ""
					? "ready"
					: "notConfigured"
				: null,
			check: connection.check,
			isChecking: connection.isChecking,
		}),
	};
}
