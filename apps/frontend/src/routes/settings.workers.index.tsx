"use client";

import { createFileRoute } from "@tanstack/react-router";

import { WorkersPage } from "#/features/workers/workers-page";

export const Route = createFileRoute("/settings/workers/")({
	component: WorkersRoute,
});

function WorkersRoute() {
	return <WorkersPage />;
}
