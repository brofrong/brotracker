"use client";

import { createFileRoute } from "@tanstack/react-router";
import z from "zod";

import {
	DEFAULT_FILTERS,
	FILMOGRAPHY_KINDS,
	FILMOGRAPHY_ROLES,
	FILMOGRAPHY_SORTS,
	type FilmographyFilters,
} from "#/features/person/filmography";
import { PersonPage } from "#/features/person/person-page";

// Unknown values in a hand-edited link fall back to the defaults.
const personSearchSchema = z.object({
	sort: z.enum(FILMOGRAPHY_SORTS).optional().catch(undefined),
	kind: z.enum(FILMOGRAPHY_KINDS).optional().catch(undefined),
	role: z.enum(FILMOGRAPHY_ROLES).optional().catch(undefined),
	library: z.boolean().optional().catch(undefined),
	guests: z.boolean().optional().catch(undefined),
});

export const Route = createFileRoute("/person/$id")({
	component: PersonRoute,
	validateSearch: personSearchSchema,
});

/** Defaults stay out of the address, so a plain link is a plain filmography. */
function changedOnly(filters: FilmographyFilters): Partial<FilmographyFilters> {
	return Object.fromEntries(
		Object.entries(filters).filter(
			([key, value]) =>
				value !== DEFAULT_FILTERS[key as keyof FilmographyFilters],
		),
	);
}

function PersonRoute() {
	const { id } = Route.useParams();
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	return (
		<PersonPage
			key={id}
			filters={{
				sort: search.sort ?? DEFAULT_FILTERS.sort,
				kind: search.kind ?? DEFAULT_FILTERS.kind,
				role: search.role ?? DEFAULT_FILTERS.role,
				library: search.library ?? DEFAULT_FILTERS.library,
				guests: search.guests ?? DEFAULT_FILTERS.guests,
			}}
			id={id}
			onFiltersChange={(filters) =>
				void navigate({
					search: changedOnly(filters),
					replace: true,
					resetScroll: false,
				})
			}
		/>
	);
}
