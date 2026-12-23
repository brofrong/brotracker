"use client";

import { createFileRoute } from "@tanstack/react-router";

import { useSettingsCompact } from "#/features/settings/use-settings-compact";
import { WorkerDetailPage } from "#/features/workers/worker-detail-page";

export const Route = createFileRoute("/settings/workers/$id")({
	component: WorkerDetailRoute,
});

function WorkerDetailRoute() {
	const { id } = Route.useParams();
	const isCompact = useSettingsCompact();
	return <WorkerDetailPage key={id} hasBackLink={!isCompact} id={id} />;
}
