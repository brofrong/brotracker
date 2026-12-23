import type { ClusterInput } from "./graph-layout";

export type RelatedItem = {
	titleId: string;
	kind: "films" | "tv";
	name: string;
	poster: string | null;
	year: number | null;
	rating: number | null;
};

export type RelatedPerson = {
	id: number;
	name: string;
	role: "director" | "creator" | "actor";
	profileUrl: string | null;
};

export type SharedItem = RelatedItem & { personIds: number[] };

export type SeasonItem = {
	number: number;
	name: string;
	poster: string | null;
	year: number | null;
	episodes: number | null;
};

export type RelatedData = {
	collection: { name: string; parts: RelatedItem[] } | null;
	people: RelatedPerson[];
	shared: SharedItem[];
};

export type ClusterKind =
	"franchise" | "seasons" | "people" | "recommendations";

export type GraphWork =
	| {
			type: "title";
			id: string;
			item: RelatedItem;
			/** 1-based place in the franchise. */
			part: number | null;
			isCurrent: boolean;
			people: string[];
	  }
	| { type: "season"; id: string; season: SeasonItem };

export type GraphCluster = ClusterInput & {
	id: ClusterKind;
	works: GraphWork[];
	people: RelatedPerson[];
	hiddenCount: number;
	isExpanded: boolean;
};

/** How many works each relation shows before the user asks for more. */
export const INITIAL_COUNT: Record<ClusterKind, number> = {
	franchise: 4,
	seasons: 4,
	people: 7,
	recommendations: 4,
};
export const EXPAND_STEP = 6;

/** `count` neighbours around `focus`, keeping order; from the start without a focus. */
export function windowAround<T>(items: T[], focus: number, count: number): T[] {
	const latestStart = Math.max(0, items.length - count);
	const start =
		focus < 0
			? 0
			: Math.min(latestStart, Math.max(0, focus - Math.floor(count / 2)));
	return items.slice(start, start + count);
}

export const personHubId = (id: number) => `person:${id}`;
export const workId = (cluster: ClusterKind, titleId: string) =>
	`${cluster}:${titleId}`;

/** Works sit next to the people they share, which keeps edges from tangling. */
function sortByPeople(items: SharedItem[], people: RelatedPerson[]) {
	const order = new Map(people.map((person, index) => [person.id, index]));
	const weight = (item: SharedItem) =>
		item.personIds.reduce((sum, id) => sum + (order.get(id) ?? 0), 0) /
		item.personIds.length;
	return [...items].sort((a, b) => weight(a) - weight(b));
}

export function byRelease<T extends { year: number | null }>(items: T[]): T[] {
	return [...items].sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
}

/** Recommendations without titles the graph already shows as franchise or shared work. */
export function otherRecommendations(
	recommendations: RelatedItem[],
	related: RelatedData | null,
): RelatedItem[] {
	const shown = new Set([
		...(related?.collection?.parts ?? []).map((item) => item.titleId),
		...(related?.shared ?? []).map((item) => item.titleId),
	]);
	return recommendations.filter((item) => !shown.has(item.titleId));
}

export function buildClusters(input: {
	titleId: string;
	related: RelatedData | null;
	seasons: SeasonItem[];
	recommendations: RelatedItem[];
	/** Works to show per relation; missing means the initial count. */
	counts: Partial<Record<ClusterKind, number>>;
}): GraphCluster[] {
	const { titleId, related, counts } = input;
	const countOf = (kind: ClusterKind) => counts[kind] ?? INITIAL_COUNT[kind];
	const clusters: GraphCluster[] = [];

	const push = (cluster: {
		id: ClusterKind;
		side: "left" | "right";
		hubs?: string[];
		people?: RelatedPerson[];
		works: GraphWork[];
		hubIdsOf?: (work: GraphWork) => string[];
		total: number;
	}) => {
		if (cluster.works.length === 0) {
			return;
		}
		const hubs = cluster.hubs ?? [cluster.id];
		const hiddenCount = cluster.total - cluster.works.length;
		const isExpanded = cluster.works.length > INITIAL_COUNT[cluster.id];
		clusters.push({
			id: cluster.id,
			side: cluster.side,
			hubs,
			people: cluster.people ?? [],
			works: cluster.works,
			items: cluster.works.map((work) => ({
				id: work.id,
				hubIds: cluster.hubIdsOf?.(work) ?? hubs,
			})),
			hiddenCount,
			isExpanded,
			hasMore: hiddenCount > 0 || isExpanded,
		});
	};

	const parts = related?.collection?.parts ?? [];
	push({
		id: "franchise",
		side: "left",
		total: parts.length,
		works: windowAround(
			parts.map((item, index): GraphWork => ({
				type: "title",
				id: workId("franchise", item.titleId),
				item,
				part: index + 1,
				isCurrent: item.titleId === titleId,
				people: [],
			})),
			parts.findIndex((item) => item.titleId === titleId),
			countOf("franchise"),
		),
	});

	const seasons = input.seasons.filter((season) => season.number > 0);
	push({
		id: "seasons",
		side: "left",
		total: seasons.length,
		works: seasons.slice(0, countOf("seasons")).map((season): GraphWork => ({
			type: "season",
			id: `season:${season.number}`,
			season,
		})),
	});

	const shared = related?.shared ?? [];
	const visible = shared.slice(0, countOf("people"));
	const people = (related?.people ?? []).filter((person) =>
		visible.some((item) => item.personIds.includes(person.id)),
	);
	const nameOf = new Map(people.map((person) => [person.id, person.name]));
	const personIdsOf = new Map(
		visible.map((item) => [workId("people", item.titleId), item.personIds]),
	);
	push({
		id: "people",
		side: "right",
		hubs: people.map((person) => personHubId(person.id)),
		people,
		total: shared.length,
		works: sortByPeople(visible, people).map((item): GraphWork => ({
			type: "title",
			id: workId("people", item.titleId),
			item,
			part: null,
			isCurrent: false,
			people: item.personIds.flatMap((id) => nameOf.get(id) ?? []),
		})),
		hubIdsOf: (work) => (personIdsOf.get(work.id) ?? []).map(personHubId),
	});

	const recommendations = otherRecommendations(input.recommendations, related);
	push({
		id: "recommendations",
		// Without shared people the right side would be empty.
		side: people.length > 0 || clusters.length === 0 ? "left" : "right",
		total: recommendations.length,
		works: byRelease(recommendations.slice(0, countOf("recommendations"))).map(
			(item): GraphWork => ({
				type: "title",
				id: workId("recommendations", item.titleId),
				item,
				part: null,
				isCurrent: false,
				people: [],
			}),
		),
	});

	return clusters;
}
