"use client";

import { createFileRoute } from "@tanstack/react-router";

import { TrackerPage } from "#/features/settings/tracker-page";

export const Route = createFileRoute("/settings/trackers/$tracker")({
	component: TrackerRoute,
});

function TrackerRoute() {
	const { tracker } = Route.useParams();
	return <TrackerPage trackerId={tracker} />;
}
