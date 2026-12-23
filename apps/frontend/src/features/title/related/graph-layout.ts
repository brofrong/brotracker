/**
 * A two-sided layered layout: the Title in the middle, relation hubs next to
 * it, works on the outer edges. Every edge runs between neighbouring columns,
 * so lines never cross a card and no force simulation is needed.
 */

export const NODE_WIDTH = 224;
export const NODE_HEIGHT = 84;
export const HUB_WIDTH = 124;
export const HUB_HEIGHT = 104;
export const CENTER_WIDTH = 160;
export const CENTER_HEIGHT = 304;
export const MORE_HEIGHT = 32;
/** Narrower than this the columns run out of room for edges: show the list. */
export const MIN_GRAPH_WIDTH = 940;
export const MAX_GRAPH_WIDTH = 1240;

export const CENTER_ID = "center";

const NODE_GAP = 12;
const CLUSTER_GAP = 36;
/**
 * A relation unfolded past this height grows downwards only, so the poster and
 * the other relations stay on the first screen instead of drifting away.
 */
const MAX_CENTERED_HEIGHT = 960;

export type GraphSide = "left" | "right";

export type ClusterInput = {
	id: string;
	side: GraphSide;
	hubs: string[];
	/** Works top to bottom, with the hubs each is connected to. */
	items: Array<{ id: string; hubIds: string[] }>;
	/** Whether to leave room for the "show more" button under the works. */
	hasMore: boolean;
};

export type Box = { x: number; y: number; width: number; height: number };

export type GraphEdge = {
	id: string;
	clusterId: string;
	from: string;
	to: string;
	path: string;
};

export type GraphLayout = {
	width: number;
	height: number;
	boxes: Record<string, Box>;
	/** "Show more" button boxes by cluster id. */
	more: Record<string, Box>;
	edges: GraphEdge[];
};

function columnHeight(count: number, itemHeight: number): number {
	return count === 0 ? 0 : count * itemHeight + (count - 1) * NODE_GAP;
}

function clusterHeight(cluster: ClusterInput): number {
	const items =
		columnHeight(cluster.items.length, NODE_HEIGHT) +
		(cluster.hasMore ? NODE_GAP + MORE_HEIGHT : 0);
	return Math.max(items, columnHeight(cluster.hubs.length, HUB_HEIGHT));
}

function sideHeight(clusters: ClusterInput[]): number {
	return (
		clusters.reduce((sum, cluster) => sum + clusterHeight(cluster), 0) +
		Math.max(0, clusters.length - 1) * CLUSTER_GAP
	);
}

/** A horizontal S-curve between the facing sides of two boxes. */
function curve(from: Box, to: Box, toY: number): string {
	const isRightward = to.x > from.x;
	const x1 = isRightward ? from.x + from.width : from.x;
	const x2 = isRightward ? to.x : to.x + to.width;
	const y1 = toY;
	const y2 = to.y + to.height / 2;
	const middle = (x1 + x2) / 2;
	return `M${x1},${y1} C${middle},${y1} ${middle},${y2} ${x2},${y2}`;
}

const middleY = (box: Box) => box.y + box.height / 2;

export function layoutGraph(
	containerWidth: number,
	clusters: ClusterInput[],
): GraphLayout {
	const width = Math.min(containerWidth, MAX_GRAPH_WIDTH);
	const sides = {
		left: clusters.filter((cluster) => cluster.side === "left"),
		right: clusters.filter((cluster) => cluster.side === "right"),
	};
	const height = Math.max(
		CENTER_HEIGHT,
		sideHeight(sides.left),
		sideHeight(sides.right),
	);

	const axis = Math.min(height, MAX_CENTERED_HEIGHT) / 2;

	const center: Box = {
		x: (width - CENTER_WIDTH) / 2,
		y: axis - CENTER_HEIGHT / 2,
		width: CENTER_WIDTH,
		height: CENTER_HEIGHT,
	};
	const columnGap = (center.x - NODE_WIDTH - HUB_WIDTH) / 2;
	const columns = {
		left: { item: 0, hub: NODE_WIDTH + columnGap },
		right: {
			item: width - NODE_WIDTH,
			hub: width - NODE_WIDTH - columnGap - HUB_WIDTH,
		},
	};

	const layout: GraphLayout = {
		width,
		height,
		boxes: { [CENTER_ID]: center },
		more: {},
		edges: [],
	};

	for (const side of ["left", "right"] as const) {
		let top = Math.max(0, axis - sideHeight(sides[side]) / 2);
		const hubCount = sides[side].reduce((n, c) => n + c.hubs.length, 0);
		let hubIndex = 0;

		for (const cluster of sides[side]) {
			const total = clusterHeight(cluster);
			const itemsHeight = columnHeight(cluster.items.length, NODE_HEIGHT);
			const isShort = itemsHeight < total && !cluster.hasMore;
			let y = top + (isShort ? (total - itemsHeight) / 2 : 0);

			for (const item of cluster.items) {
				layout.boxes[item.id] = {
					x: columns[side].item,
					y,
					width: NODE_WIDTH,
					height: NODE_HEIGHT,
				};
				y += NODE_HEIGHT + NODE_GAP;
			}
			if (cluster.hasMore) {
				layout.more[cluster.id] = {
					x: columns[side].item,
					y,
					width: NODE_WIDTH,
					height: MORE_HEIGHT,
				};
			}

			// Hubs share the height of their works evenly.
			const slot = Math.max(itemsHeight, total) / cluster.hubs.length;
			const isUnfolded =
				cluster.hubs.length === 1 && slot > MAX_CENTERED_HEIGHT;
			cluster.hubs.forEach((hubId, index) => {
				const hubMiddle = isUnfolded
					? MAX_CENTERED_HEIGHT / 2
					: slot * (index + 0.5);
				const hub: Box = {
					x: columns[side].hub,
					y: top + hubMiddle - HUB_HEIGHT / 2,
					width: HUB_WIDTH,
					height: HUB_HEIGHT,
				};
				layout.boxes[hubId] = hub;
				// Edges leave the poster at different heights, in hub order.
				hubIndex += 1;
				layout.edges.push({
					id: `${CENTER_ID}>${hubId}`,
					clusterId: cluster.id,
					from: CENTER_ID,
					to: hubId,
					path: curve(
						center,
						hub,
						center.y + (center.height * hubIndex) / (hubCount + 1),
					),
				});
			});

			for (const item of cluster.items) {
				for (const hubId of item.hubIds) {
					const hub = layout.boxes[hubId];
					const box = layout.boxes[item.id];
					if (!hub || !box) {
						continue;
					}
					layout.edges.push({
						id: `${hubId}>${item.id}`,
						clusterId: cluster.id,
						from: hubId,
						to: item.id,
						path: curve(hub, box, middleY(hub)),
					});
				}
			}

			top += total + CLUSTER_GAP;
		}
	}

	return layout;
}

/**
 * Everything to keep lit while `id` is hovered or focused: the node, its
 * neighbours and, through its hubs, the way back to the center.
 */
export function connectedTo(
	edges: Array<Pick<GraphEdge, "from" | "to">>,
	id: string,
): Set<string> {
	const lit = new Set([id]);
	for (const edge of edges) {
		if (edge.from === id) {
			lit.add(edge.to);
		}
		if (edge.to === id) {
			lit.add(edge.from);
		}
	}
	if (id !== CENTER_ID && edges.some((edge) => lit.has(edge.from))) {
		lit.add(CENTER_ID);
	}
	return lit;
}
