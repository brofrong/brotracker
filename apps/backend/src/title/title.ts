import { parseReleaseTitle } from "@brotracker/rutracker-ts/tracker/release-title";

import type { LiveSearchControl, LiveSearchSnapshot } from "../catalog";
import { scoreTorrentQuality } from "../torrent/quality-score";
import { type MatchTarget, releaseMatchesTitle } from "./release-match";
import type {
	Title,
	TitleDeps,
	TitleKind,
	TitleMeta,
	TitleMetaStatus,
	TitleRef,
	TitleRelease,
	TitleTorrentBadge,
	TitleTorrentCandidate,
	TitleTorrentHit,
	TitleTorrentsResult,
	TitleTransferCard,
	TitleWatchView,
	TmdbMeta,
	TopicLiveTorrent,
} from "./title.types";
import {
	extractTopicId,
	findTransferForTopic,
	topicUrlFromId,
} from "./topic-tag";
import { createTransferTitleResolver } from "./transfer-title";
import {
	type CheckResult,
	NO_WATCH_DETAILS,
	type TitleWatchRecord,
} from "./watch/check-topic-now";
import { parseEpisodeProgress } from "./watch/episode-progress";
import type { EngineTorrentSummary } from "./watch/sync-watches-from-engine";

/** Parallel Title lookups while building transfer cards. */
const CARD_CONCURRENCY = 4;

export function encodeTopicUrl(topicUrl: string): string {
	return Buffer.from(topicUrl, "utf8")
		.toString("base64")
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/u, "");
}

function decodeTopicUrl(encoded: string): string {
	return Buffer.from(encoded, "base64url").toString("utf8");
}

export function titleRefToId(ref: TitleRef): string {
	switch (ref.type) {
		case "tmdb":
			return ref.kind === "films"
				? `tmdb:films:${ref.tmdbId}`
				: `tmdb:tv:${ref.tmdbId}`;
		case "topic":
			return `topic:${encodeTopicUrl(ref.topicUrl)}`;
		case "qb":
			return `qb:${ref.hash}`;
	}
}

type ParsedTmdbTitleId = {
	type: "tmdb";
	kind: TitleKind;
	tmdbId: number;
};

type ParsedTopicTitleId = {
	type: "topic";
	topicUrl: string;
};

type ParsedQbTitleId = {
	type: "qb";
	hash: string;
};

type ParsedTitleId = ParsedTmdbTitleId | ParsedTopicTitleId | ParsedQbTitleId;

export function parseTitleId(id: string): ParsedTitleId | null {
	if (id.startsWith("tmdb:films:")) {
		const tmdbId = Number(id.slice("tmdb:films:".length));
		if (!Number.isFinite(tmdbId)) {
			return null;
		}
		return { type: "tmdb", kind: "films", tmdbId };
	}

	if (id.startsWith("tmdb:tv:")) {
		const tmdbId = Number(id.slice("tmdb:tv:".length));
		if (!Number.isFinite(tmdbId)) {
			return null;
		}
		return { type: "tmdb", kind: "tv", tmdbId };
	}

	if (id.startsWith("topic:")) {
		return {
			type: "topic",
			topicUrl: decodeTopicUrl(id.slice("topic:".length)),
		};
	}

	if (id.startsWith("qb:")) {
		return { type: "qb", hash: id.slice("qb:".length) };
	}

	return null;
}

const emptyMeta = (): TitleMeta => ({
	poster: null,
	backdrop: null,
	name: null,
	year: null,
	overview: null,
	genres: [],
	cast: [],
	crew: [],
	similar: [],
	runtimeMinutes: null,
	status: null,
	seasons: null,
	originalName: null,
	alternativeNames: [],
	seasonAirYears: {},
	lastAirYear: null,
});

function metaFromTmdb({
	kind: _kind,
	voteAverage: _voteAverage,
	voteCount: _voteCount,
	...meta
}: TmdbMeta): TitleMeta {
	return meta;
}

/** What a release name alone tells about its Title: names and year, no artwork. */
function metaFromRelease(release: TitleRelease | null): TitleMeta {
	if (!release) {
		return emptyMeta();
	}
	const { names, year } = parseReleaseTitle(release.title);
	return {
		...emptyMeta(),
		name: names[0] ?? release.title,
		originalName: names[1] ?? null,
		year,
	};
}

function badgesFor(candidate: TitleTorrentCandidate): TitleTorrentBadge[] {
	const badges: TitleTorrentBadge[] = [];
	if (candidate.resolution) {
		badges.push(candidate.resolution);
	}
	if (candidate.hdr === "HDR") {
		badges.push("HDR");
	}
	return badges;
}

function toTitleTorrentHit(
	candidate: TitleTorrentCandidate,
	target: MatchTarget | null,
): TitleTorrentHit {
	return {
		torrentId: candidate.torrentId,
		topicUrl: candidate.topicUrl,
		title: candidate.title,
		size: candidate.size,
		seeds: candidate.seeds,
		leeches: candidate.leeches,
		qualityScore: scoreTorrentQuality({
			seeds: candidate.seeds,
			size: candidate.size,
			hdr: candidate.hdr,
			resolution: candidate.resolution,
		}),
		badges: badgesFor(candidate),
		torrentFileUrl: candidate.torrentFileUrl,
		forumId: candidate.forumId,
		matches:
			target === null ||
			releaseMatchesTitle(parseReleaseTitle(candidate.title), target),
	};
}

function matchTargetFrom(
	kind: TitleKind | null,
	meta: Pick<TitleMeta, "name" | "originalName" | "alternativeNames" | "year">,
): MatchTarget | null {
	const names = [meta.name, meta.originalName, ...meta.alternativeNames].filter(
		(name): name is string => Boolean(name?.trim()),
	);
	if (names.length === 0) {
		return null;
	}
	return {
		kind: kind ?? "films",
		year: meta.year,
		names,
	};
}

function progressForWatch(
	record: TitleWatchRecord,
	engineTorrents: EngineTorrentSummary[],
): TitleWatchView["progress"] {
	if (!record.qbHash) {
		return null;
	}
	const torrent = engineTorrents.find((item) => item.hash === record.qbHash);
	if (!torrent) {
		return null;
	}
	return parseEpisodeProgress(torrent.name);
}

export function toWatchView(
	record: TitleWatchRecord,
	engineTorrents: EngineTorrentSummary[],
): TitleWatchView {
	return {
		id: record.id,
		topicUrl: record.topicUrl,
		kind: record.kind,
		watch: record.watch,
		source: record.source,
		season: record.season,
		waitingOutcome: record.waitingOutcome,
		waitingOutcomeDetail: record.waitingOutcomeDetail,
		lastCheckedAt: record.lastCheckedAt,
		lastChangedAt: record.lastChangedAt,
		lastError: record.lastError,
		progress: record.episodes ?? progressForWatch(record, engineTorrents),
	};
}

/** Engine torrents for episode progress; empty when the engine is unreachable. */
export async function listEngineTorrentsSafe(deps: {
	listEngineTorrents: () => Promise<EngineTorrentSummary[]>;
}): Promise<EngineTorrentSummary[]> {
	try {
		return await deps.listEngineTorrents();
	} catch {
		return [];
	}
}

/** Language of the Title name/poster/year stored on a watch. */
const WATCH_META_LANGUAGE = "ru-RU";

/** What a watch remembers about its Title for the watchlist. */
type WatchTitleInfo = {
	name: string;
	poster: string | null;
	year: number | null;
};

export class TitleAddError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "TitleAddError";
	}
}

export class TitleWatchError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "TitleWatchError";
	}
}

export class TitleLinkError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "TitleLinkError";
	}
}

export function createTitleModule(deps: TitleDeps) {
	/** Fresh manual tracking watch for a Topic; callers override what they know. */
	function newWatchRecord(topicUrl: string, kind: TitleKind): TitleWatchRecord {
		return {
			id: crypto.randomUUID(),
			topicUrl,
			titleId: null,
			kind,
			watch: "tracking",
			source: "manual",
			season: null,
			titleName: null,
			poster: null,
			year: null,
			size: null,
			registeredAt: null,
			contentHash: null,
			qbHash: null,
			lastCheckedAt: null,
			lastChangedAt: null,
			lastError: null,
			waitingOutcome: null,
			waitingOutcomeDetail: null,
			...NO_WATCH_DETAILS,
			createdAt: deps.now(),
		};
	}

	/** Fills the Title's name/poster/year on a watch that doesn't have them yet. */
	async function backfillWatch(
		record: TitleWatchRecord,
		known: WatchTitleInfo | null,
	): Promise<TitleWatchRecord> {
		if (!known) {
			return record;
		}
		const filled: TitleWatchRecord = {
			...record,
			titleName: record.titleName ?? known.name,
			poster: record.poster ?? known.poster,
			year: record.year ?? known.year,
		};
		if (
			filled.titleName === record.titleName &&
			filled.poster === record.poster &&
			filled.year === record.year
		) {
			return record;
		}
		try {
			await deps.saveWatch(filled);
		} catch {
			// best-effort; a missing name only affects the watchlist display
		}
		return filled;
	}

	/**
	 * The Title's watch. `known` fills a watch's missing name/poster/year only
	 * from a `ru-RU` request, the language rows created by «Жду» use.
	 * The engine is asked only when there is a watch to show progress for, or a series
	 * to auto-link.
	 */
	async function resolveWatchForTitle(
		titleId: string,
		facet: TitleKind,
		known: WatchTitleInfo | null,
		language: string,
	): Promise<TitleWatchView | null> {
		const byTitle = await deps.loadWatchByTitleId(titleId);
		if (byTitle) {
			const record =
				language === WATCH_META_LANGUAGE
					? await backfillWatch(byTitle, known)
					: byTitle;
			return toWatchView(record, await listEngineTorrentsSafe(deps));
		}

		// Auto-linking an engine transfer onto the Title is for series only.
		const query = known?.name.trim();
		if (facet !== "tv" || !query) {
			return null;
		}

		try {
			const linked = await linkAutoWatchToTitle(titleId, query);
			return linked
				? toWatchView(linked, await listEngineTorrentsSafe(deps))
				: null;
		} catch {
			return null;
		}
	}

	/** Whether some engine torrent is watched for no Title yet. */
	async function hasUnlinkedWatch(live: TopicLiveTorrent[]): Promise<boolean> {
		const watches = await Promise.all(
			live.flatMap(({ topicId }) =>
				topicId === null
					? []
					: [deps.loadWatchByTopicUrl(topicUrlFromId(topicId))],
			),
		);
		return watches.some(
			(watch) => watch?.titleId === null && watch.watch !== "off",
		);
	}

	async function linkAutoWatchToTitle(
		titleId: string,
		query: string,
	): Promise<TitleWatchRecord | null> {
		const live = await deps.listTopicTorrents();
		// The search waits for every tracker and `get` holds the whole page, so
		// ask only when there is something to link.
		if (!(await hasUnlinkedWatch(live))) {
			return null;
		}
		const search = await deps.searchTorrents(query);
		const candidates = search.status === "ok" ? search.tracker : search.local;

		for (const candidate of candidates) {
			const topicId = extractTopicId(candidate.topicUrl) ?? candidate.torrentId;
			const transfer = findTransferForTopic(topicId, live);
			if (!transfer) {
				continue;
			}
			const existing = await deps.loadWatchByTopicUrl(candidate.topicUrl);
			if (!existing || existing.watch === "off") {
				continue;
			}
			if (existing.titleId && existing.titleId !== titleId) {
				continue;
			}
			const linked: TitleWatchRecord = {
				...existing,
				titleId,
				qbHash: existing.qbHash ?? transfer.hash,
			};
			await deps.saveWatch(linked);
			return linked;
		}

		return null;
	}

	/**
	 * A release added by hand for a Title on «Жду»: the waiting watch gets the
	 * Topic (films → downloading, series → tracking). When another row already
	 * watches that Topic for no or the same Title, it takes the Title and the
	 * waiting row goes; a Topic watched for another Title leaves both rows as
	 * they are. Either way the unique `topic_url` never collides.
	 */
	async function attachTopicToWaiting(
		waiting: TitleWatchRecord,
		topicUrl: string,
		kind: TitleKind,
		releaseTitle: string | null,
	): Promise<void> {
		const startedState = kind === "films" ? "downloading" : "tracking";
		const changedAt = deps.now();
		const owner = await deps.loadWatchByTopicUrl(topicUrl);

		if (owner && owner.id !== waiting.id) {
			if (owner.titleId !== null && owner.titleId !== waiting.titleId) {
				// The topic is watched for another Title: touch neither row.
				return;
			}
			await deps.saveWatch({
				...owner,
				titleId: waiting.titleId,
				kind: owner.kind ?? kind,
				watch: owner.watch === "off" ? startedState : owner.watch,
				season: owner.season ?? waiting.season,
				titleName: owner.titleName ?? waiting.titleName,
				poster: owner.poster ?? waiting.poster,
				year: owner.year ?? waiting.year,
				lastChangedAt: changedAt,
			});
			await deps.deleteWatch(waiting.id);
		} else {
			await deps.saveWatch({
				...waiting,
				topicUrl,
				kind,
				watch: startedState,
				source: "manual",
				qbHash: null,
				lastChangedAt: changedAt,
				lastError: null,
				waitingOutcome: null,
				waitingOutcomeDetail: null,
				releaseTitle,
				findings: null,
				episodes: null,
				packDownloadedAt: null,
			});
		}

		try {
			await deps.recordEvent({
				titleId: waiting.titleId,
				topicUrl,
				kind: "download-started",
				message: releaseTitle,
			});
		} catch {
			// best-effort; the feed must not fail the add
		}
	}

	/**
	 * Follows a series release added by hand. The Title may be followed by
	 * another Topic already (the same season on another tracker, a better rip):
	 * the release added last takes over and the earlier row is switched off, not
	 * deleted, so the engine sync does not bring it back. A release of another
	 * season is followed next to it.
	 */
	async function followAddedSeries(
		existing: TitleWatchRecord | null,
		topicUrl: string,
		titleId: string | undefined,
	): Promise<void> {
		const base = existing ?? newWatchRecord(topicUrl, "tv");
		const followed: TitleWatchRecord = {
			...base,
			titleId: titleId ?? base.titleId,
			kind: base.kind ?? "tv",
			watch: base.watch === "off" ? "tracking" : base.watch,
		};

		const current = titleId ? await deps.loadWatchByTitleId(titleId) : null;
		if (
			!current ||
			current.id === base.id ||
			current.watch === "off" ||
			current.watch === "waiting"
		) {
			await deps.saveWatch(followed);
			return;
		}

		const release = await deps.judgeRelease?.(current, topicUrl);
		const season =
			(release ? parseReleaseTitle(release.title).season : null) ?? base.season;
		const takesOver =
			season === null || current.season === null || season === current.season;
		await deps.saveWatch({
			...followed,
			season,
			titleName: base.titleName ?? current.titleName,
			poster: base.poster ?? current.poster,
			year: base.year ?? current.year,
			schedule: base.schedule ?? current.schedule,
			keepWatching: takesOver ? current.keepWatching : base.keepWatching,
		});
		if (takesOver) {
			await deps.saveWatch({
				...current,
				watch: "off",
				lastChangedAt: deps.now(),
			});
		}
	}

	/** Best-effort: without a known release the page simply stays unnamed. */
	async function loadReleaseSafe(
		ref: ParsedTopicTitleId | ParsedQbTitleId,
	): Promise<TitleRelease | null> {
		try {
			return (
				(await deps.loadRelease?.(
					ref.type === "topic"
						? { topicUrl: ref.topicUrl }
						: { hash: ref.hash },
				)) ?? null
			);
		} catch {
			return null;
		}
	}

	async function findTopicInQbForTitle(
		titleId: string,
	): Promise<{ topicUrl: string; qbHash: string; size: number } | null> {
		const title = await module.get({ id: titleId });
		const query = title.meta.name?.trim();
		if (!query) {
			return null;
		}

		const [search, live] = await Promise.all([
			deps.searchTorrents(query),
			deps.listTopicTorrents(),
		]);

		const candidates = search.status === "ok" ? search.tracker : search.local;

		for (const candidate of candidates) {
			const topicId = extractTopicId(candidate.topicUrl) ?? candidate.torrentId;
			const transfer = findTransferForTopic(topicId, live);
			if (transfer) {
				return {
					topicUrl: candidate.topicUrl,
					qbHash: transfer.hash,
					size: candidate.size,
				};
			}
		}

		return null;
	}

	const module = {
		resolve(ref: TitleRef): { id: string } {
			return { id: titleRefToId(ref) };
		},

		async get(
			input: ({ id: string } | { ref: TitleRef }) & { language?: string },
		): Promise<Title> {
			const id = "id" in input ? input.id : titleRefToId(input.ref);
			const language = input.language ?? "ru-RU";
			const parsed = parseTitleId(id);

			if (!parsed) {
				return {
					id,
					facet: null,
					metaStatus: "empty",
					meta: emptyMeta(),
					ratings: await deps.getRatings({ titleId: id }),
					watch: null,
				};
			}

			if (parsed.type === "topic" || parsed.type === "qb") {
				const release = await loadReleaseSafe(parsed);
				return {
					id,
					facet: null,
					metaStatus: "empty",
					meta: metaFromRelease(release),
					ratings: await deps.getRatings({ titleId: id }),
					watch: null,
					...(release ? { release } : {}),
				};
			}

			const outcome = await deps.fetchTmdbMeta(
				parsed.kind,
				parsed.tmdbId,
				language,
			);

			if (outcome.status !== "ok") {
				const facet = parsed.kind;
				return {
					id,
					facet,
					metaStatus: "degraded",
					meta: emptyMeta(),
					ratings: await deps.getRatings({
						titleId: id,
						tmdbKind: parsed.kind,
						tmdbId: parsed.tmdbId,
					}),
					watch: await resolveWatchForTitle(id, facet, null, language),
				};
			}

			const metaStatus: TitleMetaStatus = "ok";
			const ratings = await deps.getRatings({
				titleId: id,
				tmdbKind: parsed.kind,
				tmdbId: parsed.tmdbId,
				tmdbVoteAverage: outcome.meta.voteAverage,
				tmdbVoteCount: outcome.meta.voteCount,
			});

			return {
				id,
				facet: parsed.kind,
				metaStatus,
				meta: metaFromTmdb(outcome.meta),
				ratings,
				watch: await resolveWatchForTitle(
					id,
					parsed.kind,
					{
						name: outcome.meta.name,
						poster: outcome.meta.poster,
						year: outcome.meta.year,
					},
					language,
				),
			};
		},

		async torrents(input: {
			id: string;
			query?: string;
			language?: string;
		}): Promise<TitleTorrentsResult> {
			const title = await this.get({
				id: input.id,
				language: input.language,
			});
			const query = input.query?.trim() || title.meta.name?.trim();
			if (!query) {
				return { status: "empty", items: [] };
			}

			const [search, live] = await Promise.all([
				deps.searchTorrents(query),
				deps.listTopicTorrents(),
			]);

			let source: "local" | "tracker" = "local";
			let status: TitleTorrentsResult["status"] = "degraded";
			let candidates: TitleTorrentCandidate[] = search.local;

			if (search.status === "ok") {
				source = "tracker";
				status = "ok";
				candidates = search.tracker;
			} else if (search.local.length === 0) {
				return { status: "empty", items: [] };
			}

			const target = matchTargetFrom(title.facet, title.meta);

			const items = candidates
				.map((candidate) => {
					const topicId =
						extractTopicId(candidate.topicUrl) ?? candidate.torrentId;
					return {
						...toTitleTorrentHit(candidate, target),
						source,
						transfer: findTransferForTopic(topicId, live),
					};
				})
				.sort((a, b) => b.qualityScore - a.qualityScore);

			return { status, items };
		},

		/**
		 * Live tracker search for a Title. Reads only the TMDB names it matches
		 * releases by: `get` may itself wait for the trackers.
		 */
		async *torrentsLive(
			input: { id: string; query: string; language: string },
			control: LiveSearchControl = {},
		): AsyncGenerator<LiveSearchSnapshot<TitleTorrentHit>> {
			const parsed = parseTitleId(input.id);
			const targetPromise =
				parsed?.type === "tmdb"
					? deps
							.fetchTmdbMeta(parsed.kind, parsed.tmdbId, input.language)
							.then((outcome) =>
								outcome.status === "ok"
									? matchTargetFrom(parsed.kind, outcome.meta)
									: null,
							)
							.catch(() => null)
					: Promise.resolve(null);

			for await (const snapshot of deps.searchTorrentsLive(
				input.query,
				control,
			)) {
				const target = await targetPromise;
				yield {
					sources: snapshot.sources,
					results: snapshot.results.map((candidate) =>
						toTitleTorrentHit(candidate, target),
					),
				};
			}
		},

		async add(input: {
			torrentFileUrl: string;
			kind: TitleKind;
			topicUrl: string;
			titleId?: string;
		}): Promise<{ ok: true }> {
			const topicId = extractTopicId(input.topicUrl);
			if (!topicId) {
				throw new TitleAddError("Invalid topic URL: missing topic id");
			}

			await deps.addFromTracker(input.torrentFileUrl, input.kind, topicId);

			// Save topic link for both films and tv when titleId is provided
			if (input.titleId) {
				await deps.upsertLink(`topic:${topicId}`, input.titleId);
				const titleWatch = await deps.loadWatchByTitleId(input.titleId);
				if (titleWatch?.watch === "waiting") {
					const release = await deps.judgeRelease?.(titleWatch, input.topicUrl);
					// Something to watch meanwhile: the person still waits for the
					// release they described.
					if (titleWatch.wanted && release && !release.fits) {
						return { ok: true };
					}
					await attachTopicToWaiting(
						titleWatch,
						input.topicUrl,
						input.kind,
						release?.title ?? null,
					);
					return { ok: true };
				}
			}

			if (input.kind === "tv") {
				const existing = await deps.loadWatchByTopicUrl(input.topicUrl);
				if (
					!existing ||
					existing.watch === "off" ||
					(input.titleId && !existing.titleId)
				) {
					await followAddedSeries(existing, input.topicUrl, input.titleId);
				}
			}

			return { ok: true };
		},

		async setWatch(input: {
			id: string;
			watch: "tracking" | "paused";
			topicUrl?: string;
		}): Promise<{ ok: true }> {
			// A Title may still have several rows (one per season topic, old
			// model): a given topic picks its own row, so another row is never
			// re-pointed at it (or collides with it on the unique topic_url).
			const byTopic = input.topicUrl
				? await deps.loadWatchByTopicUrl(input.topicUrl)
				: null;
			const existing = byTopic ?? (await deps.loadWatchByTitleId(input.id));
			let topicUrl = input.topicUrl ?? existing?.topicUrl ?? null;
			let qbHash = existing?.qbHash ?? null;
			let size = existing?.size ?? null;

			if (!topicUrl) {
				const found = await findTopicInQbForTitle(input.id);
				if (!found) {
					throw new TitleWatchError(
						"Нет раздачи сериала в загрузках для follow",
					);
				}
				topicUrl = found.topicUrl;
				qbHash = found.qbHash;
				size = found.size;
			}

			const previous = existing ?? (await deps.loadWatchByTopicUrl(topicUrl));

			const base = previous ?? newWatchRecord(topicUrl, "tv");
			await deps.saveWatch({
				...base,
				topicUrl,
				titleId: input.id,
				kind: base.kind ?? "tv",
				watch: input.watch,
				size: base.size ?? size,
				qbHash: base.qbHash ?? qbHash,
			});

			return { ok: true };
		},

		async checkNow(input: { id: string }): Promise<CheckResult> {
			let record = await deps.loadWatchByTitleId(input.id);
			if (!record) {
				const found = await findTopicInQbForTitle(input.id);
				if (!found) {
					return {
						status: "failed",
						checkedAt: deps.now(),
						message: "Нет follow или раздачи в загрузках",
					};
				}
				record = {
					...newWatchRecord(found.topicUrl, "tv"),
					titleId: input.id,
					size: found.size,
					qbHash: found.qbHash,
				};
				await deps.saveWatch(record);
			} else if (!record.titleId) {
				await deps.saveWatch({ ...record, titleId: input.id });
			}

			if (!record.topicUrl) {
				return {
					status: "failed",
					checkedAt: deps.now(),
					message: "Раздача для этого тайтла ещё не найдена",
				};
			}

			return module.checkTopic({
				topicUrl: record.topicUrl,
				titleId: input.id,
			});
		},

		/**
		 * Checks one Topic now — the row that watches `topicUrl`, whatever other
		 * rows its Title has. Same queue path as the nightly worker: a manual
		 * WatchTask drained through processWatchTask instead of an ad-hoc
		 * checkTopicNow. Events are recorded inside checkTopicNow via the bound
		 * recordEvent dep.
		 */
		async checkTopic(input: {
			topicUrl: string;
			titleId: string | null;
		}): Promise<CheckResult> {
			const task = await deps.enqueueWatchTask({
				topicUrl: input.topicUrl,
				titleId: input.titleId,
				trigger: "manual",
			});
			const outcome = await deps.processWatchTask(task.id);

			if (outcome.outcome === "processed") {
				return outcome.checkResult;
			}

			return {
				status: "failed",
				checkedAt: deps.now(),
				message: "Не удалось выполнить проверку задачи",
			};
		},

		/**
		 * Map live qB hash → Title id. Priority: manual `qb:<hash>` link, then a
		 * `topic:<id>` link recorded on add, then a TitleWatch for the same
		 * torrent hash or Topic.
		 */
		async transferLinks(): Promise<{ links: Record<string, string> }> {
			const [allLinks, topicTorrents, watches] = await Promise.all([
				deps.loadAllLinks(),
				deps.listTopicTorrents(),
				deps.listTitledWatches(),
			]);

			const titleIdFor = createTransferTitleResolver(allLinks, watches);
			const links: Record<string, string> = {};
			for (const torrent of topicTorrents) {
				const titleId = titleIdFor(torrent.hash, torrent.topicId);
				if (titleId) {
					links[torrent.hash] = titleId;
				}
			}

			return { links };
		},

		/**
		 * Poster cards for linked transfers, keyed by info hash. A Title that
		 * fails or has no metadata is left out (the UI shows a placeholder).
		 * Read-only on purpose: the torrents list calls this on every load, so it
		 * must not go through `get`, which can search trackers and link watches.
		 */
		async transferCards(input?: {
			language?: string;
		}): Promise<{ cards: Record<string, TitleTransferCard> }> {
			const { links } = await module.transferLinks();
			const byTitleId = new Map<string, TitleTransferCard>();
			const queue = [...new Set(Object.values(links))];

			async function worker() {
				for (let id = queue.pop(); id; id = queue.pop()) {
					const parsed = parseTitleId(id);
					if (parsed?.type !== "tmdb") {
						continue;
					}
					try {
						const outcome = await deps.fetchTmdbMeta(
							parsed.kind,
							parsed.tmdbId,
							input?.language ?? "ru-RU",
						);
						if (outcome.status === "ok") {
							const { name, poster, year } = outcome.meta;
							byTitleId.set(id, {
								titleId: id,
								name,
								poster,
								year,
								kind: parsed.kind,
							});
						}
					} catch {
						// one broken Title must not hide the other posters
					}
				}
			}
			await Promise.all(Array.from({ length: CARD_CONCURRENCY }, worker));

			const cards: Record<string, TitleTransferCard> = {};
			for (const [hash, titleId] of Object.entries(links)) {
				const card = byTitleId.get(titleId);
				if (card) {
					cards[hash] = card;
				}
			}

			return { cards };
		},

		async linkTransfer(input: {
			hash: string;
			titleId: string;
		}): Promise<{ ok: true }> {
			if (!input.titleId.startsWith("tmdb:")) {
				throw new TitleLinkError("Only TMDB titles can be linked");
			}

			await deps.upsertLink(`qb:${input.hash}`, input.titleId);
			return { ok: true };
		},
	};

	return module;
}

export type TitleModule = ReturnType<typeof createTitleModule>;

export type { FetchTmdbMetaOutcome, TitleDeps } from "./title.types";
export type { CheckResult } from "./watch/check-topic-now";
