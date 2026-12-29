import { existsSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";

import { createHTTPServer } from "@trpc/server/adapters/standalone";
import { applyWSSHandler } from "@trpc/server/adapters/ws";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import { WebSocketServer } from "ws";

import { appRouter } from "./appRouter";
import { auth, countUsers, getAuthMode, initAuth } from "./auth/auth";
import { buildAuthModeResponse } from "./auth/auth-mode";
import { runMigrations } from "./db/migrate";
import { engine, getStreamKey, startEngine, stopEngine } from "./engine";
import { EngineUnavailableError } from "./engine/engine.types";
import { startTransferSnapshotScheduler } from "./home/transfer-history";
import { tryServeMedia } from "./http/media-proxy";
import { tryServeStatic } from "./http/static";
import { createStreamHandler } from "./http/stream-proxy";
import { startPlex } from "./plex";
import { ensureBetterAuthSecret } from "./settings/app-settings";
import { recordActivity, startTorrentLog } from "./stats";
import { ensureBucket } from "./storage/s3";
import { startTrackerWarmup } from "./torrent/tracker-warmup";
import { createContext } from "./trpc/context";
import { env } from "./utils/env";
import { logger } from "./utils/logger";
import { startWorkers } from "./workers";

await runMigrations();

startPlex();
startEngine();

startTransferSnapshotScheduler({ onSample: recordActivity });
startTorrentLog();
startWorkers();
startTrackerWarmup();

const betterAuthSecret = await ensureBetterAuthSecret();
initAuth(betterAuthSecret);

try {
	await ensureBucket();
} catch (err) {
	logger.warn({ err }, "MinIO bucket bootstrap failed; continuing without S3");
}

const staticDir = path.resolve(
	env.STATIC_DIR ?? path.join(import.meta.dir, "../public"),
);
const staticEnabled = existsSync(staticDir);

if (staticEnabled) {
	logger.info({ staticDir }, "Serving frontend static assets");
} else {
	logger.info(
		{ staticDir },
		"No frontend static dir; API-only (set STATIC_DIR or build public/)",
	);
}

function applyCorsHeaders(req: IncomingMessage, res: ServerResponse) {
	res.setHeader("Access-Control-Allow-Origin", env.CORS_ORIGIN);
	res.setHeader("Access-Control-Allow-Credentials", "true");
	res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS");
	const requested = req.headers["access-control-request-headers"];
	res.setHeader(
		"Access-Control-Allow-Headers",
		typeof requested === "string" ? requested : "content-type",
	);
}

const authHandler = toNodeHandler(auth);

const tryServeStream = createStreamHandler({
	getSession: (req) =>
		auth.api.getSession({ headers: fromNodeHeaders(req.headers) }),
	getKey: getStreamKey,
	openStream: (hash, fileIdx, init) => engine.openStream(hash, fileIdx, init),
	detail: (hash) => engine.torrentDetail(hash),
	publicBaseUrl: env.BETTER_AUTH_URL,
	nowSec: () => Math.floor(Date.now() / 1000),
	isEngineUnavailable: (error) => error instanceof EngineUnavailableError,
});

const server = createHTTPServer({
	router: appRouter,
	createContext,
	basePath: "/trpc/",
	allowBatching: true,
	onError({ error, path: rpcPath, type }) {
		logger.error({ err: error, path: rpcPath, type }, "tRPC request error");
	},
	middleware(req, res, next) {
		applyCorsHeaders(req, res);
		if (req.method === "OPTIONS") {
			res.statusCode = 204;
			res.end();
			return;
		}
		const url = req.url ?? "";
		const pathname = url.split("?")[0] ?? "";
		if (pathname === "/api/auth/mode" && req.method === "GET") {
			void (async () => {
				try {
					const body = buildAuthModeResponse({
						mode: getAuthMode(),
						userCount: await countUsers(),
					});
					res.setHeader("Content-Type", "application/json");
					res.statusCode = 200;
					res.end(JSON.stringify(body));
				} catch (err) {
					logger.error({ err }, "Failed to resolve auth mode");
					res.statusCode = 500;
					res.end(JSON.stringify({ error: "Internal Server Error" }));
				}
			})();
			return;
		}
		if (url.startsWith("/api/auth")) {
			return authHandler(req, res);
		}
		void (async () => {
			if (await tryServeMedia(req, res)) {
				return;
			}
			if (await tryServeStream(req, res)) {
				return;
			}
			if (staticEnabled && tryServeStatic(req, res, staticDir)) {
				return;
			}
			next();
		})();
	},
});

const wss = new WebSocketServer({ server });

applyWSSHandler({
	wss,
	router: appRouter,
	createContext,
	keepAlive: {
		enabled: true,
		pingMs: 30_000,
		pongWaitMs: 5_000,
	},
});

server.listen(env.PORT);

logger.info({ port: env.PORT, staticEnabled }, "Server is running");

async function shutdown(signal: NodeJS.Signals): Promise<void> {
	logger.info({ signal }, "Shutting down");
	await stopEngine();
	process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
