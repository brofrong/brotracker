"use client";

import { createFileRoute, Outlet } from "@tanstack/react-router";

import { SettingsFrame } from "#/features/settings/settings-page";

export const Route = createFileRoute("/settings/workers")({
	component: () => (
		<SettingsFrame>
			<Outlet />
		</SettingsFrame>
	),
});
