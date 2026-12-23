import { describe, expect, test } from "vitest";

import {
	type Box,
	CENTER_ID,
	type ClusterInput,
	connectedTo,
	layoutGraph,
	MAX_GRAPH_WIDTH,
	MIN_GRAPH_WIDTH,
} from "./graph-layout";

const cluster = (
	id: string,
	side: "left" | "right",
	count: number,
	hubs = [`${id}-hub`],
	hasMore = false,
): ClusterInput => ({
	id,
	side,
	hubs,
	items: Array.from({ length: count }, (_, i) => ({
		id: `${id}-${i}`,
		hubIds: [hubs[i % hubs.length] as string],
	})),
	hasMore,
});

const overlaps = (a: Box, b: Box) =>
	a.x < b.x + b.width &&
	b.x < a.x + a.width &&
	a.y < b.y + b.height &&
	b.y < a.y + a.height;

describe("layoutGraph", () => {
	const people = ["p1", "p2", "p3", "p4", "p5", "p6"];
	const cases: Array<[string, number, ClusterInput[]]> = [
		[
			"franchise, recommendations and people",
			1148,
			[
				cluster("franchise", "left", 4, undefined, true),
				cluster("recommendations", "left", 4, undefined, true),
				cluster("people", "right", 6, people, true),
			],
		],
		[
			"narrowest, more people than works",
			MIN_GRAPH_WIDTH,
			[cluster("franchise", "left", 1), cluster("people", "right", 2, people)],
		],
		[
			"one side fully expanded",
			2000,
			[cluster("franchise", "left", 26), cluster("people", "right", 3, ["p1"])],
		],
		["one small cluster", 1000, [cluster("franchise", "left", 1)]],
	];

	test.each(cases)(
		"%s: nothing overlaps or leaves the canvas",
		(_, width, input) => {
			const layout = layoutGraph(width, input);
			const boxes = [
				...Object.values(layout.boxes),
				...Object.values(layout.more),
			];

			expect(layout.width).toBeLessThanOrEqual(MAX_GRAPH_WIDTH);
			boxes.forEach((box, index) => {
				expect(box.x).toBeGreaterThanOrEqual(0);
				expect(box.y).toBeGreaterThanOrEqual(0);
				expect(box.x + box.width).toBeLessThanOrEqual(layout.width);
				expect(box.y + box.height).toBeLessThanOrEqual(layout.height);
				for (const other of boxes.slice(index + 1)) {
					expect(overlaps(box, other)).toBe(false);
				}
			});
		},
	);

	test("unfolding one side grows downwards and leaves the rest in place", () => {
		const rest = cluster("people", "right", 6, people);
		const [some, all] = [15, 38].map((count) =>
			layoutGraph(1148, [cluster("seasons", "left", count), rest]),
		);
		for (const id of [CENTER_ID, "seasons-hub", "p1", "people-0"]) {
			expect(all?.boxes[id]).toEqual(some?.boxes[id]);
		}
	});

	test("connects the center to every hub and hubs to their works", () => {
		const layout = layoutGraph(1100, [
			{
				id: "people",
				side: "right",
				hubs: ["p1", "p2"],
				items: [
					{ id: "a", hubIds: ["p1", "p2"] },
					{ id: "b", hubIds: ["p2"] },
				],
				hasMore: false,
			},
		]);
		expect(layout.edges.map((edge) => edge.id)).toEqual([
			"center>p1",
			"center>p2",
			"p1>a",
			"p2>a",
			"p2>b",
		]);
	});
});

describe("connectedTo", () => {
	const edges = [
		{ from: CENTER_ID, to: "p1" },
		{ from: CENTER_ID, to: "p2" },
		{ from: "p1", to: "a" },
		{ from: "p2", to: "a" },
		{ from: "p2", to: "b" },
	];

	test("a work lights its people and the center, not its neighbours", () => {
		expect([...connectedTo(edges, "a")].sort()).toEqual([
			"a",
			CENTER_ID,
			"p1",
			"p2",
		]);
	});

	test("a person lights their works", () => {
		expect([...connectedTo(edges, "p2")].sort()).toEqual([
			"a",
			"b",
			CENTER_ID,
			"p2",
		]);
	});
});
