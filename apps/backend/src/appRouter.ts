import { engineRouter } from "./engine/engine.router";
import { homeRouter } from "./home/home.router";
import { personRouter } from "./person/person.router";
import { plexRouter } from "./plex/plex.router";
import { settingsRouter } from "./settings/settings.router";
import { statsRouter } from "./stats/stats.router";
import { titleRouter } from "./title/title.router";
import { torrentRouter } from "./torrent/torrent.router";
import { protectedProcedure, router } from "./trpc";
import { workersRouter } from "./workers/workers.router";

export const appRouter = router({
	hello: protectedProcedure.query(() => "Hello, World!"),
	home: homeRouter,
	torrent: torrentRouter,
	engine: engineRouter,
	settings: settingsRouter,
	title: titleRouter,
	person: personRouter,
	plex: plexRouter,
	workers: workersRouter,
	stats: statsRouter,
});

export type AppRouter = typeof appRouter;
