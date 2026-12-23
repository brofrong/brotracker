"use client";

import { createFileRoute } from "@tanstack/react-router";

import { SearchPage } from "#/features/search/search-page";
import { searchParamsSchema } from "#/features/search/search-params";

export const Route = createFileRoute("/search")({
	component: SearchRoute,
	validateSearch: searchParamsSchema,
});

function SearchRoute() {
	return <SearchPage params={Route.useSearch()} />;
}
