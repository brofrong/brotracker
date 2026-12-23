import { detectTorrentMediaType } from "@brotracker/rutracker-ts/tracker/media-type";

/** What a release is; decides its placeholder, filter chip and default folder. */
export const RELEASE_KINDS = [
	"films",
	"tv",
	"games",
	"software",
	"audio",
	"books",
	"other",
] as const;

export type ReleaseKind = (typeof RELEASE_KINDS)[number];

type ReleaseInfo = {
	torrentId: string;
	forumId: string;
	/** Forum name on RuTracker, a category number elsewhere. */
	category: string;
	title: string;
};

/** Kinozal sections that aren't films or series. */
const KINOZAL_KINDS: Record<string, ReleaseKind> = {
	"2": "audio",
	"3": "audio",
	"4": "audio",
	"5": "audio",
	"42": "audio",
	"41": "books",
	"23": "games",
	"32": "software",
	"40": "software",
};

/** RuTracker forum names, the telling ones. */
const FORUM_KINDS: [RegExp, ReleaseKind][] = [
	[/сериал|дорам/i, "tv"],
	[
		/аудиокниг|lossless|lossy|музык|саундтрек|дискограф|радиоспектакл/i,
		"audio",
	],
	[/книг|журнал|комикс|учебник|манга/i, "books"],
	[/игр[ыа]|playstation|xbox|nintendo|\bps[1-5v]\b|psp/i, "games"],
	[/программ|софт|операционн|плагин|windows|linux|macos|android/i, "software"],
	[/фильм|кино|видео|мульт|аниме/i, "films"],
];

/** A whole word; `\b` doesn't know Cyrillic. */
const word = (pattern: string) =>
	new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, "iu");

const VIDEO = word(
	"WEB-?DL(?:-?Rip)?(?:-HEVC|-AVC)?|WEB-?Rip|BD-?Rip|BD-?Remux|Blu-?Ray|HDTV(?:-?Rip)?|HD-?Rip|DVD-?Rip|HDDVD-?Rip|SAT-?Rip|TV-?Rip|CAM-?Rip|PCRec|2160p|1080[pi]|720p|480p",
);
const SEASON =
	/\[S\d{1,2}|(?<![\p{L}\p{N}])S\d{1,2}(?:E\d+|-\d+)?(?![\p{L}\p{N}])|сезон|серии:|\d+\s+из\s+\d+/iu;
const AUDIO =
	/аудиокниг|аудиоспектакл|радиоспектакл|дискограф|lossless|(?<![\p{L}\p{N}])(?:MP3|FLAC|ALAC|APE|AAC|M4B|DSD|WavPack|Hi-?Res|Vinyl-?Rip)(?![\p{L}\p{N}])/iu;
const BOOK = word("PDF|FB2|EPUB|MOBI|DJVU|CBR|CBZ|RTF|AZW3");
const GAME = word(
	"PS[1-5]|PSP|PS Vita|Xbox(?: \\w+)?|Switch|NSW|DLCs?|GOG|Steam-?Rip|FitGirl|Decepticon|xatab|qoob|Wanterlude|R\\.G\\. ?[^|]*",
);
const SOFTWARE = word(
	"x64|x86|Portable|macOS|ISO|KpoJIuK|elchupacabra|m0nkrus|D!akov|Diakov|TryRooM|\\d+\\.\\d+\\.\\d+\\.\\d+",
);

/** Release titles mix in Cyrillic look-alikes: «МР3», «РС». */
function latinize(title: string): string {
	return title.replaceAll("МР3", "MP3").replaceAll("РС", "PC");
}

function kindFromTitle(rawTitle: string): ReleaseKind {
	const title = latinize(rawTitle);
	if (VIDEO.test(title)) {
		return SEASON.test(title) ? "tv" : "films";
	}
	if (AUDIO.test(title)) return "audio";
	if (BOOK.test(title)) return "books";
	if (GAME.test(title)) return "games";
	if (SOFTWARE.test(title)) return "software";
	if (word("RePack").test(title)) return "games";
	if (word("PC").test(title)) return "software";
	return "other";
}

/** The tracker's own category when it says, the release title otherwise. */
export function releaseKind(release: ReleaseInfo): ReleaseKind {
	const known = detectTorrentMediaType(release.torrentId, release.forumId);
	if (known) {
		return known;
	}
	if (release.torrentId.startsWith("kinozal:")) {
		const kind = KINOZAL_KINDS[release.forumId];
		if (kind) {
			return kind;
		}
	}
	const fromTitle = kindFromTitle(release.title);
	if (fromTitle !== "other") {
		return fromTitle;
	}
	return (
		FORUM_KINDS.find(([pattern]) => pattern.test(release.category))?.[1] ??
		"other"
	);
}
