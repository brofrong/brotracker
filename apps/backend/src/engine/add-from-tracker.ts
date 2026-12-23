import type { TitleKind } from "../title/title.types";
import {
	isAllowedTrackerTorrentUrl,
	TorrentFilePreconditionError,
} from "../torrent/torrent-file";
import type { Engine } from "./engine.types";
import { EngineRequestError, EngineUnavailableError } from "./engine.types";

export {
	isAllowedRutrackerTorrentUrl,
	isAllowedTrackerTorrentUrl,
} from "../torrent/torrent-file";

export class AddFromTrackerPreconditionError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "AddFromTrackerPreconditionError";
	}
}

export class AddFromTrackerGatewayError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "AddFromTrackerGatewayError";
	}
}

export type AddFromTrackerDeps = {
	fetchTorrentFile: (torrentFileUrl: string) => Promise<Uint8Array>;
	addTorrent: Engine["addTorrent"];
};

/** Folder for a kind of Title, or the one the user picked. */
export type AddTarget = TitleKind | { presetId: string };

export function createAddFromTracker(deps: AddFromTrackerDeps) {
	return async function addFromTracker(
		torrentFileUrl: string,
		target: AddTarget,
		topicId: string | null,
	): Promise<void> {
		if (!isAllowedTrackerTorrentUrl(torrentFileUrl)) {
			throw new AddFromTrackerPreconditionError(
				"Некорректный URL торрент-файла",
			);
		}

		let bytes: Uint8Array;
		try {
			bytes = await deps.fetchTorrentFile(torrentFileUrl);
		} catch (error) {
			if (
				error instanceof AddFromTrackerPreconditionError ||
				error instanceof AddFromTrackerGatewayError
			) {
				throw error;
			}
			if (error instanceof TorrentFilePreconditionError) {
				throw new AddFromTrackerPreconditionError(error.message);
			}
			throw new AddFromTrackerGatewayError(
				error instanceof Error ? error.message : String(error),
			);
		}

		try {
			await deps.addTorrent({
				source: { kind: "bytes", bytes },
				target: typeof target === "string" ? { presetKind: target } : target,
				topicId,
			});
		} catch (error) {
			// Engine-down/engine-request failures carry their own semantics (mapped to
			// PRECONDITION_FAILED / BAD_GATEWAY at the router); only wrap truly unknown errors.
			if (
				error instanceof EngineUnavailableError ||
				error instanceof EngineRequestError ||
				error instanceof RangeError
			) {
				throw error;
			}
			throw new AddFromTrackerGatewayError(
				error instanceof Error ? error.message : String(error),
			);
		}
	};
}
