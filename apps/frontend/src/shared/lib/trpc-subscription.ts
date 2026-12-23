import type { AppRouter } from "@brotracker/backend/appRouter";
import { createTRPCClient, createWSClient, wsLink } from "@trpc/client";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";

import { env } from "./env";

/** Live engine torrent (runtime session state). */
export type LiveTransfer =
	inferRouterOutputs<AppRouter>["engine"]["list"][number];

/** Engine supervisor status (starting / ready / unavailable), plus its listen port. */
export type EngineStatusUpdate =
	inferRouterOutputs<AppRouter>["engine"]["status"];

function getBackendWsUrl(): string {
	const host = env.VITE_BACKEND_URL.trim();
	if (!host || host === "/") {
		const protocol =
			typeof window !== "undefined" && window.location.protocol === "https:"
				? "wss:"
				: "ws:";
		const hostname =
			typeof window !== "undefined" ? window.location.host : "localhost";
		return `${protocol}//${hostname}`;
	}
	if (host.startsWith("https://")) {
		return host.replace("https://", "wss://");
	}
	if (host.startsWith("http://")) {
		return host.replace("http://", "ws://");
	}
	return `ws://${host}`;
}

let subscriptionClient: ReturnType<typeof createTRPCClient<AppRouter>> | null =
	null;

function getSubscriptionClient() {
	if (typeof window === "undefined") {
		throw new Error(
			"WebSocket subscriptions are only available in the browser",
		);
	}

	if (!subscriptionClient) {
		const wsClient = createWSClient({
			url: getBackendWsUrl(),
			// Notices a connection that died silently (sleep, network change).
			keepAlive: { enabled: true, intervalMs: 10_000, pongTimeoutMs: 5_000 },
		});

		subscriptionClient = createTRPCClient<AppRouter>({
			links: [wsLink({ client: wsClient })],
		});
	}

	return subscriptionClient;
}

export function subscribeToTransferUpdates(handlers: {
	onData: (transfers: LiveTransfer[]) => void;
	onError: (error: Error) => void;
}) {
	return getSubscriptionClient().engine.listUpdates.subscribe(undefined, {
		onData: handlers.onData,
		onError: handlers.onError,
	});
}

/** Streams the engine's own status (starting/ready/unavailable) over the same WS link. */
export function subscribeToEngineStatus(handlers: {
	onData: (status: EngineStatusUpdate) => void;
	onError: (error: Error) => void;
}) {
	return getSubscriptionClient().engine.statusUpdates.subscribe(undefined, {
		onData: handlers.onData,
		onError: handlers.onError,
	});
}

type RouterInputs = inferRouterInputs<AppRouter>;
type RouterOutputs = inferRouterOutputs<AppRouter>;

type EventOf<TOutput> =
	TOutput extends AsyncIterable<infer TEvent> ? TEvent : never;

type TorrentSearchSnapshot = EventOf<RouterOutputs["torrent"]["searchLive"]>;
type TitleTorrentsSnapshot = EventOf<RouterOutputs["title"]["torrentsLive"]>;

/** What one tracker is doing in a live search. */
export type TrackerSearchState = TorrentSearchSnapshot["sources"][number];

/** A release in the live search of the search page. */
export type TorrentSearchHit = TorrentSearchSnapshot["results"][number];

/** A release in the live search of a Title. */
export type TitleTorrentHit = TitleTorrentsSnapshot["results"][number];

export type LiveSearchHandlers<TItem> = {
	/** The whole search as of now, best quality first. */
	onData: (snapshot: {
		sources: TrackerSearchState[];
		results: TItem[];
	}) => void;
	/** `false` once the connection drops, `true` when it is back. */
	onConnectionChange: (isConnected: boolean) => void;
	onError: (error: Error) => void;
	/** The server ended the stream. */
	onComplete: () => void;
};

function toSubscriptionObserver<TItem>(handlers: LiveSearchHandlers<TItem>) {
	return {
		onData: handlers.onData,
		onError: handlers.onError,
		onComplete: handlers.onComplete,
		onConnectionStateChange: (connection: {
			state: string;
			error: unknown;
		}) => {
			// Connecting for the first time has no error and is not a loss.
			handlers.onConnectionChange(
				connection.state !== "connecting" || connection.error === null,
			);
		},
	};
}

/** Live search on every enabled tracker (`useTrackerSearch` for the search page). */
export function subscribeToTorrentSearch(
	input: RouterInputs["torrent"]["searchLive"],
	handlers: LiveSearchHandlers<TorrentSearchHit>,
) {
	return getSubscriptionClient().torrent.searchLive.subscribe(
		input,
		toSubscriptionObserver(handlers),
	);
}

/** The same search for a Title: each release says whether it matches. */
export function subscribeToTitleTorrents(
	input: RouterInputs["title"]["torrentsLive"],
	handlers: LiveSearchHandlers<TitleTorrentHit>,
) {
	return getSubscriptionClient().title.torrentsLive.subscribe(
		input,
		toSubscriptionObserver(handlers),
	);
}
