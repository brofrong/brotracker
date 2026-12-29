"use client";

import { createFileRoute } from "@tanstack/react-router";

import { CleanupPage } from "#/features/cleanup/cleanup-page";

export const Route = createFileRoute("/torrents_/cleanup")({
	component: CleanupPage,
});
