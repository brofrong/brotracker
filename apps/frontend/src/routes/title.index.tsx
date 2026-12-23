"use client";

import { createFileRoute } from "@tanstack/react-router";

import { browseSearchSchema } from "#/features/title/browse-filters";
import { TitleBrowsePage } from "#/features/title/title-browse-page";

export const Route = createFileRoute("/title/")({
	component: TitleBrowseRoute,
	validateSearch: browseSearchSchema,
});

function TitleBrowseRoute() {
	return <TitleBrowsePage filters={Route.useSearch()} />;
}
