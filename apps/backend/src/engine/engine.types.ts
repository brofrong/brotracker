/** Thrown when the rqbit engine process cannot be reached at all (down, not started, connection refused). */
export class EngineUnavailableError extends Error {
	constructor(message = "Torrent engine is unavailable") {
		super(message);
		this.name = "EngineUnavailableError";
	}
}

/** Thrown when rqbit answered but with a non-2xx HTTP status. */
export class EngineRequestError extends Error {
	status: number;

	constructor(status: number, message: string) {
		super(message);
		this.name = "EngineRequestError";
		this.status = status;
	}
}
