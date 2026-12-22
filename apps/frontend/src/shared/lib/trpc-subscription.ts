import type { AppRouter } from "@brotracker/backend/appRouter";
import { createTRPCClient, createWSClient, wsLink } from "@trpc/client";
import type { inferRouterOutputs } from "@trpc/server";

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
