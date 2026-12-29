"use client";

import { createFileRoute } from "@tanstack/react-router";

import { PlexSettings } from "#/features/settings/plex-settings";

export const Route = createFileRoute("/settings/plex")({
	component: PlexSettingsRoute,
});

function PlexSettingsRoute() {
	return <PlexSettings />;
}
