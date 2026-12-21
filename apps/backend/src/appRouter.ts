import { engineRouter } from "./engine/engine.router";
import { homeRouter } from "./home/home.router";
import { personRouter } from "./person/person.router";
import { qbMigrationRouter } from "./qb-migration/qb-migration.router";
import { settingsRouter } from "./settings/settings.router";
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
	workers: workersRouter,
	qbMigration: qbMigrationRouter,
});

export type AppRouter = typeof appRouter;
