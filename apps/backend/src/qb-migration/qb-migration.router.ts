import { TRPCError } from "@trpc/server";
import { z } from "zod";

import {
	EngineRequestError,
	EngineUnavailableError,
} from "../engine/engine.types";
import { engine } from "../engine/index";
import {
	deleteQbittorrent,
	loadDownloadsConfig,
} from "../settings/provider-config.live";
import { loadQbittorrentConfig } from "../settings/qbittorrent-config";
import { protectedProcedure, router } from "../trpc";
import { env } from "../utils/env";
import { migrationRunner } from "./index";
import {
	defaultMappings,
	type PathMapping,
	planMigration,
	type PlannedItem,
	type QbItem,
} from "./plan-migration";
import {
	getTorrentFiles,
	getTorrents,
	QbittorrentNotConfiguredError,
} from "./qb.client";

const pathMappingSchema = z.object({
	from: z.string().min(1),
	to: z.string().min(1),
});

const hashesSchema = z.array(z.string().min(1)).min(1);

/** Maps qB-not-configured and network failures from a scan/plan to `BAD_GATEWAY`; lets engine errors through. */
function mapQbMigrationError(error: unknown): never {
	if (error instanceof QbittorrentNotConfiguredError) {
		throw new TRPCError({ code: "BAD_GATEWAY", message: error.message });
	}
	if (error instanceof EngineUnavailableError) {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "engine_unavailable",
		});
	}
	if (error instanceof EngineRequestError) {
		throw new TRPCError({ code: "BAD_GATEWAY", message: error.message });
	}
	throw new TRPCError({
		code: "BAD_GATEWAY",
		message: error instanceof Error ? error.message : String(error),
	});
}

async function loadQbItems(): Promise<QbItem[]> {
	const torrents = await getTorrents();
	return Promise.all(
		torrents.map(async (torrent) => {
			const files = await getTorrentFiles(torrent.hash);
			return {
				hash: torrent.hash,
				name: torrent.name,
				savePath: torrent.save_path,
				contentPath: torrent.content_path,
				isMultiFile: files.length > 1,
				addedOn: torrent.added_on,
				tags: torrent.tags,
				skippedFiles: files
					.filter((file) => file.priority === 0)
					.map((file) => file.index),
				fileCount: files.length,
			};
		}),
	);
}

async function loadEngineHashes(): Promise<Set<string>> {
	const torrents = await engine.listTorrents();
	return new Set(torrents.map((torrent) => torrent.id.toLowerCase()));
}

async function buildPlannedItems(
	mappings: PathMapping[],
): Promise<PlannedItem[]> {
	const [qbItems, engineHashes] = await Promise.all([
		loadQbItems(),
		loadEngineHashes(),
	]);
	return planMigration(qbItems, mappings, engineHashes);
}

export const qbMigrationRouter = router({
	scan: protectedProcedure.query(async () => {
		const qbConfig = await loadQbittorrentConfig();
		if (!qbConfig) {
			return { configured: false as const, mappings: [], items: [] };
		}

		try {
			const downloads = await loadDownloadsConfig();
			const mappings = defaultMappings(
				{ filmsPath: qbConfig.filmsPath, seriesPath: qbConfig.seriesPath },
				env.DOWNLOADS_DIR,
				downloads,
			);
			const items = await buildPlannedItems(mappings);
			return { configured: true as const, mappings, items };
		} catch (error) {
			mapQbMigrationError(error);
		}
	}),

	plan: protectedProcedure
		.input(z.object({ mappings: z.array(pathMappingSchema) }))
		.query(async ({ input }) => {
			try {
				const items = await buildPlannedItems(input.mappings);
				return { items };
			} catch (error) {
				mapQbMigrationError(error);
			}
		}),

	run: protectedProcedure
		.input(
			z.object({
				mappings: z.array(pathMappingSchema),
				hashes: hashesSchema,
			}),
		)
		.mutation(async ({ input }) => {
			let items: PlannedItem[];
			try {
				items = await buildPlannedItems(input.mappings);
			} catch (error) {
				mapQbMigrationError(error);
			}

			const selected = items.filter((item) => input.hashes.includes(item.hash));
			try {
				migrationRunner.run(selected);
			} catch (error) {
				throw new TRPCError({
					code: "CONFLICT",
					message: error instanceof Error ? error.message : String(error),
				});
			}
			return { ok: true as const };
		}),

	status: protectedProcedure.query(() => migrationRunner.status()),

	removeFromQb: protectedProcedure
		.input(z.object({ hashes: hashesSchema }))
		.mutation(async ({ input }) => {
			await migrationRunner.removeFromQb(input.hashes);
			return { ok: true as const };
		}),

	/** Deletes the `qbittorrent` provider row; the wizard is a one-off, so qB is no longer used after this. */
	finish: protectedProcedure.mutation(async () => {
		await deleteQbittorrent();
		return { ok: true as const };
	}),
});
