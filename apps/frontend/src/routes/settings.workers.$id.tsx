"use client";

import { createFileRoute } from "@tanstack/react-router";

import { WorkerDetailPage } from "#/features/workers/worker-detail-page";

export const Route = createFileRoute("/settings/workers/$id")({
	component: WorkerDetailRoute,
});

function WorkerDetailRoute() {
	const { id } = Route.useParams();
	return <WorkerDetailPage key={id} id={id} />;
}
