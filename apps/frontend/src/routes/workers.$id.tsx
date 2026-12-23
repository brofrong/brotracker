"use client";

import { createFileRoute, redirect } from "@tanstack/react-router";

/** Workers moved into settings; old links keep working. */
export const Route = createFileRoute("/workers/$id")({
	beforeLoad: ({ params: { id } }) => {
		throw redirect({
			to: "/settings/workers/$id",
			params: { id },
			replace: true,
		});
	},
});
