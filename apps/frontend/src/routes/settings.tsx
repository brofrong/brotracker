"use client";

import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import z from "zod";

import { SettingsLayout } from "#/features/settings/settings-layout";
import { legacySectionPath } from "#/features/settings/settings-location";

const settingsSearchSchema = z.object({
	section: z.string().optional().catch(undefined),
});

export const Route = createFileRoute("/settings")({
	validateSearch: settingsSearchSchema,
	// Old single-page links (`/settings?section=kinozal`) open the matching module.
	beforeLoad: ({ search: { section } }) => {
		const path = section ? legacySectionPath(section) : null;
		if (path) {
			throw redirect({ to: path });
		}
	},
	component: SettingsLayoutRoute,
});

function SettingsLayoutRoute() {
	return (
		<SettingsLayout>
			<Outlet />
		</SettingsLayout>
	);
}
