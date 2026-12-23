"use client";

import { createFileRoute, redirect } from "@tanstack/react-router";

/** Workers moved into settings; old links keep working. */
export const Route = createFileRoute("/workers/")({
	beforeLoad: () => {
		throw redirect({ to: "/settings/workers", replace: true });
	},
});
