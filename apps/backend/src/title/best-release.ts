import type { WatchlistSettings } from "../settings/watchlist-settings";
import { pickBestAvailable } from "./release-pick";
import {
	effectiveRules,
	isHdrRelease,
	type RejectReason,
	type WantedRelease,
} from "./release-rules";
import type {
	Title,
	TitleKind,
	TitleTorrentCandidate,
	TopicLiveTorrent,
} from "./title.types";
import { extractTopicId, findTransferForTopic } from "./topic-tag";
import { buildWaitingTarget } from "./waiting-target";

export type BestReleaseDeps = {
	getTitle: (titleId: string) => Promise<Title>;
	/** Throws when trackers are unavailable. */
	searchTracker: (query: string) => Promise<TitleTorrentCandidate[]>;
	loadRules: () => Promise<WatchlistSettings>;
	/** The person's own rules for this Title, when they set some. */
	loadWanted: (titleId: string) => Promise<WantedRelease | null>;
	listTopicTorrents: () => Promise<TopicLiveTorrent[]>;
};

export type BestRelease = {
	kind: TitleKind;
	title: string;
	topicUrl: string;
	torrentId: string;
	torrentFileUrl: string;
	size: number;
	seeds: number;
	resolution: TitleTorrentCandidate["resolution"];
	isHdr: boolean;
	/** Rules it breaks; empty when it can be downloaded without asking. */
	reasons: RejectReason[];
	isInDownloads: boolean;
};

/** «Скачать»: one search on every tracker, one release out of it. */
export function createBestRelease(deps: BestReleaseDeps) {
	return async (input: {
		titleId: string;
		/** tv: which season to get. */
		season: number | null;
	}): Promise<BestRelease | null> => {
		const [title, settings, wanted] = await Promise.all([
			deps.getTitle(input.titleId),
			deps.loadRules(),
			deps.loadWanted(input.titleId),
		]);
		const target = buildWaitingTarget(title, { season: input.season });
		if (!target) {
			return null;
		}

		const rules = effectiveRules(settings, wanted);
		const found = new Map<string, TitleTorrentCandidate>();
		const pickAfter = async (queries: string[]) => {
			for (const query of queries) {
				for (const candidate of await deps.searchTracker(query)) {
					found.set(candidate.torrentId, candidate);
				}
			}
			return pickBestAvailable([...found.values()], target, rules);
		};
		// Someone is waiting for the answer: a bare name brings hundreds of rows, so
		// it is asked only when name and year (or season) gave nothing good.
		const isBare = (query: string) => target.names.includes(query);
		let best = await pickAfter(target.queries.filter((q) => !isBare(q)));
		if (!best || best.reasons.length > 0) {
			best = await pickAfter(target.queries.filter(isBare));
		}
		if (!best) {
			return null;
		}

		const { candidate, reasons } = best;
		const topicId = extractTopicId(candidate.topicUrl);
		// The engine being down is found out when the download is added.
		const live = await deps.listTopicTorrents().catch(() => []);
		return {
			kind: target.kind,
			title: candidate.title,
			topicUrl: candidate.topicUrl,
			torrentId: candidate.torrentId,
			torrentFileUrl: candidate.torrentFileUrl,
			size: candidate.size,
			seeds: candidate.seeds,
			resolution: candidate.resolution,
			isHdr: isHdrRelease(candidate),
			reasons,
			isInDownloads:
				topicId !== null && findTransferForTopic(topicId, live) !== null,
		};
	};
}
