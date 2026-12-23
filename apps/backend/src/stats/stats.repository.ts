import { type SQL, sql } from "drizzle-orm";

import { db } from "../db/db";
import { engineTorrentStats } from "../db/engine/engine-torrent-stats.schema";
import { titleLinks } from "../db/title/title-link.schema";
import { titleWatchEvents } from "../db/title/title-watch-event.schema";
import { titleWatches } from "../db/title/title-watch.schema";
import { torrents } from "../db/torrent/torrent.schema";
import { transferDailySpeedStats } from "../db/transfer/transfer-daily-speed-stats.schema";
import { transferHourlyStats } from "../db/transfer/transfer-hourly-stats.schema";
import { transferSnapshots } from "../db/transfer/transfer-snapshot.schema";
import { workerRuns } from "../db/workers/worker-run.schema";
import type { PresetKind } from "../settings/downloads-config";
import type {
	Counters,
	DatedValue,
	LibraryHdr,
	LibraryKind,
	LibraryResolution,
	LibraryTorrent,
	LibraryTracker,
	Slice,
	SpeedTotals,
	StatsRepository,
	WaitRecord,
} from "./stats.types";

/** Daily counters are 24 h apart, so any moment has a reading at most 12 h away. */
const NEAREST_READING = sql.raw("interval '12 hours'");
const DISK_CHART_DAYS = 90;
const DISK_TREND_DAYS = 30;
const TOP_TORRENTS = 5;
const RARE_MAX_SEEDS = 3;
const RECENT_RUNS = 30;

/** Postgres returns bigint and numeric as strings. */
type Numeric = string | number | bigint;
type NullableNumeric = Numeric | null;

function num(value: NullableNumeric): number | null {
	return value === null ? null : Number(value);
}

/** Timestamps leave the database as ISO text, untouched by driver time zones. */
function iso(expression: SQL): SQL {
	return sql`to_char(${expression} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
}

function presetKindSql(presets: { id: string; kind: PresetKind }[]): SQL {
	return sql`(${JSON.stringify(
		Object.fromEntries(presets.map((preset) => [preset.id, preset.kind])),
	)}::text::jsonb ->> s.folder_preset_id)`;
}

/**
 * The torrents in the engine with their kind, quality and tracker. The folder
 * says whether it is a film or a show; without one, the linked Title does.
 */
function libraryCte(presets: { id: string; kind: PresetKind }[]): SQL {
	return sql`library AS (
		SELECT
			s.info_hash,
			s.name,
			s.size_bytes,
			s.uploaded_bytes,
			c.seeds,
			c.last_seen_at,
			coalesce(
				${presetKindSql(presets)},
				CASE split_part(coalesce(by_topic.title_id, by_hash.title_id), ':', 2)
					WHEN 'films' THEN 'films'
					WHEN 'tv' THEN 'tv'
				END,
				'unknown'
			) AS kind,
			coalesce(c.resolution, s.resolution, 'unknown') AS resolution,
			coalesce(c.hdr, s.hdr, 'unknown') AS hdr,
			CASE
				WHEN s.topic_id IS NULL THEN 'none'
				WHEN s.topic_id LIKE '%:%' THEN split_part(s.topic_id, ':', 1)
				ELSE 'rutracker'
			END AS tracker
		FROM ${engineTorrentStats} s
		LEFT JOIN ${torrents} c ON c.torrent_id = s.topic_id
		LEFT JOIN ${titleLinks} by_topic ON by_topic.key = 'topic:' || s.topic_id
		LEFT JOIN ${titleLinks} by_hash ON by_hash.key = 'qb:' || s.info_hash
		WHERE s.removed_at IS NULL
	)`;
}

export function createStatsRepository(
	database: Pick<typeof db, "execute"> = db,
): StatsRepository {
	async function first<T extends Record<string, unknown>>(
		query: SQL,
	): Promise<T | undefined> {
		return (await database.execute<T>(query))[0];
	}

	async function torrentsBy(
		column: "size_bytes" | "uploaded_bytes",
		where: SQL,
	): Promise<LibraryTorrent[]> {
		const rows = await database.execute<{
			info_hash: string;
			name: string;
			size_bytes: Numeric;
			uploaded_bytes: Numeric;
			is_removed: boolean;
		}>(sql`
			SELECT info_hash, name, size_bytes, uploaded_bytes,
				removed_at IS NOT NULL AS is_removed
			FROM ${engineTorrentStats}
			WHERE ${where}
			ORDER BY ${sql.raw(column)} DESC, info_hash
			LIMIT ${TOP_TORRENTS}
		`);
		return rows.map((row) => ({
			infoHash: row.info_hash,
			name: row.name,
			sizeBytes: Number(row.size_bytes),
			uploadedBytes: Number(row.uploaded_bytes),
			isRemoved: row.is_removed,
		}));
	}

	async function peakSpeed(
		column: "max_download_speed" | "max_upload_speed",
	): Promise<DatedValue | null> {
		const row = await first<{ date: string; value: Numeric }>(sql`
			SELECT day::text AS date, ${sql.raw(column)} AS value
			FROM ${transferDailySpeedStats}
			WHERE ${sql.raw(column)} > 0
			ORDER BY ${sql.raw(column)} DESC, day
			LIMIT 1
		`);
		return row ? { date: row.date, value: Number(row.value) } : null;
	}

	return {
		async countersAt({ moments, timezone, now }) {
			// Readings come from two logs: hourly counters and, before those were
			// kept, one per UTC day. Each moment takes the closest reading of
			// either; "now" and later take the newest one.
			const rows = await database.execute<{
				downloaded: NullableNumeric;
				uploaded: NullableNumeric;
			}>(sql`
				WITH input AS (
					SELECT ord, value::timestamp AT TIME ZONE ${timezone}::text AS at
					FROM jsonb_array_elements_text(${JSON.stringify(moments)}::text::jsonb)
						WITH ORDINALITY AS t(value, ord)
				),
				moments AS (
					SELECT
						ord,
						least(at, ${now.toISOString()}::timestamptz) AS at,
						at >= ${now.toISOString()}::timestamptz AS is_latest
					FROM input
				)
				SELECT reading.downloaded, reading.uploaded
				FROM moments m
				LEFT JOIN LATERAL (
					SELECT downloaded, uploaded
					FROM (
						(SELECT hour + interval '1 hour' AS taken_at,
							downloaded_bytes AS downloaded, uploaded_bytes AS uploaded
						FROM ${transferHourlyStats}
						WHERE hour <= m.at - interval '1 hour' AND downloaded_bytes IS NOT NULL
						ORDER BY hour DESC LIMIT 1)
						UNION ALL
						(SELECT hour + interval '1 hour', downloaded_bytes, uploaded_bytes
						FROM ${transferHourlyStats}
						WHERE hour > m.at - interval '1 hour' AND downloaded_bytes IS NOT NULL
						ORDER BY hour LIMIT 1)
						UNION ALL
						(SELECT (day + 1)::timestamp AT TIME ZONE 'UTC', downloaded_bytes, uploaded_bytes
						FROM ${transferSnapshots}
						WHERE day < (m.at AT TIME ZONE 'UTC')::date
						ORDER BY day DESC LIMIT 1)
						UNION ALL
						(SELECT (day + 1)::timestamp AT TIME ZONE 'UTC', downloaded_bytes, uploaded_bytes
						FROM ${transferSnapshots}
						WHERE day >= (m.at AT TIME ZONE 'UTC')::date
						ORDER BY day LIMIT 1)
					) readings
					WHERE taken_at >= m.at - ${NEAREST_READING}
						AND (m.is_latest OR taken_at <= m.at + ${NEAREST_READING})
					ORDER BY
						CASE WHEN m.is_latest THEN taken_at END DESC,
						abs(extract(epoch FROM taken_at - m.at))
					LIMIT 1
				) reading ON true
				ORDER BY m.ord
			`);
			return rows.map((row): Counters | null =>
				row.downloaded === null || row.uploaded === null
					? null
					: {
							downloadedBytes: Number(row.downloaded),
							uploadedBytes: Number(row.uploaded),
						},
			);
		},

		async latestCounters() {
			const row = await first<{ downloaded: Numeric; uploaded: Numeric }>(sql`
				SELECT downloaded_bytes AS downloaded, uploaded_bytes AS uploaded
				FROM ${transferSnapshots}
				ORDER BY day DESC
				LIMIT 1
			`);
			return row
				? {
						downloadedBytes: Number(row.downloaded),
						uploadedBytes: Number(row.uploaded),
					}
				: null;
		},

		async recordingStart(timezone) {
			const row = await first<{
				first_day: string | null;
				first_hourly_day: string | null;
				first_hour: string | null;
			}>(sql`
				SELECT
					(SELECT min(day)::text FROM ${transferSnapshots}) AS first_day,
					(min(hour) AT TIME ZONE ${timezone}::text)::date::text AS first_hourly_day,
					${iso(sql`min(hour)`)} AS first_hour
				FROM ${transferHourlyStats}
			`);
			return {
				firstDay: row?.first_day ?? null,
				firstHourlyDay: row?.first_hourly_day ?? null,
				firstHour: row?.first_hour ?? null,
			};
		},

		async speeds({ from, to, timezone, granularity }) {
			// Local days from the hourly log; days before it from the UTC-day log.
			const rows = await database.execute<{
				start: string;
				min_down: NullableNumeric;
				max_down: NullableNumeric;
				sum_down: Numeric;
				n_down: Numeric;
				min_up: NullableNumeric;
				max_up: NullableNumeric;
				sum_up: Numeric;
				n_up: Numeric;
			}>(sql`
				WITH hourly_start AS (
					SELECT (min(hour) AT TIME ZONE ${timezone}::text)::date AS day
					FROM ${transferHourlyStats}
				),
				days AS (
					SELECT (hour AT TIME ZONE ${timezone}::text)::date AS day,
						min_download_speed, max_download_speed, sum_download_speed, active_download_samples,
						min_upload_speed, max_upload_speed, sum_upload_speed, active_upload_samples
					FROM ${transferHourlyStats}
					WHERE hour >= ${from}::timestamp AT TIME ZONE ${timezone}::text
						AND hour < (${to}::date + 1)::timestamp AT TIME ZONE ${timezone}::text
					UNION ALL
					SELECT day,
						min_download_speed, max_download_speed, sum_download_speed, active_download_samples,
						min_upload_speed, max_upload_speed, sum_upload_speed, active_upload_samples
					FROM ${transferDailySpeedStats}
					WHERE day BETWEEN ${from}::date AND ${to}::date
						AND day < coalesce((SELECT day FROM hourly_start), 'infinity'::date)
				)
				SELECT
					greatest(date_trunc(${granularity}::text, day::timestamp)::date, ${from}::date)::text AS start,
					min(min_download_speed) AS min_down,
					max(max_download_speed) AS max_down,
					sum(sum_download_speed) AS sum_down,
					sum(active_download_samples) AS n_down,
					min(min_upload_speed) AS min_up,
					max(max_upload_speed) AS max_up,
					sum(sum_upload_speed) AS sum_up,
					sum(active_upload_samples) AS n_up
				FROM days
				GROUP BY 1
			`);
			return new Map(
				rows.map((row) => {
					const download: SpeedTotals = {
						min: num(row.min_down),
						max: num(row.max_down),
						sum: Number(row.sum_down),
						samples: Number(row.n_down),
					};
					const upload: SpeedTotals = {
						min: num(row.min_up),
						max: num(row.max_up),
						sum: Number(row.sum_up),
						samples: Number(row.n_up),
					};
					return [row.start, { download, upload }];
				}),
			);
		},

		async hours({ from, to, timezone }) {
			const rows = await database.execute<{
				weekday: Numeric;
				hour: Numeric;
				samples: Numeric;
				down: Numeric;
				up: Numeric;
			}>(sql`
				SELECT
					extract(isodow FROM local) AS weekday,
					extract(hour FROM local) AS hour,
					sum(samples) AS samples,
					sum(sum_download_speed) AS down,
					sum(sum_upload_speed) AS up
				FROM (
					SELECT hour AT TIME ZONE ${timezone}::text AS local,
						samples, sum_download_speed, sum_upload_speed
					FROM ${transferHourlyStats}
					WHERE hour >= ${from}::timestamp AT TIME ZONE ${timezone}::text
						AND hour < (${to}::date + 1)::timestamp AT TIME ZONE ${timezone}::text
				) h
				GROUP BY 1, 2
				ORDER BY 1, 2
			`);
			return rows.map((row) => ({
				weekday: Number(row.weekday),
				hour: Number(row.hour),
				samples: Number(row.samples),
				sumDownloadSpeed: Number(row.down),
				sumUploadSpeed: Number(row.up),
			}));
		},

		async library(presets) {
			const [slices, largest, mostUploaded, facts, rare, catalog] =
				await Promise.all([
					database.execute<{
						dimension: "kind" | "resolution" | "hdr" | "tracker" | null;
						key: string | null;
						count: Numeric;
						size: NullableNumeric;
					}>(sql`
						WITH ${libraryCte(presets)}
						SELECT
							CASE
								WHEN grouping(kind) = 0 THEN 'kind'
								WHEN grouping(resolution) = 0 THEN 'resolution'
								WHEN grouping(hdr) = 0 THEN 'hdr'
								WHEN grouping(tracker) = 0 THEN 'tracker'
							END AS dimension,
							coalesce(kind, resolution, hdr, tracker) AS key,
							count(*) AS count,
							sum(size_bytes) AS size
						FROM library
						GROUP BY GROUPING SETS ((kind), (resolution), (hdr), (tracker), ())
						ORDER BY size DESC NULLS LAST, key
					`),
					torrentsBy("size_bytes", sql`removed_at IS NULL AND size_bytes > 0`),
					torrentsBy("uploaded_bytes", sql`uploaded_bytes > 0`),
					first<{ since: string | null }>(sql`
						SELECT ${iso(sql`min(first_seen_at)`)} AS since
						FROM ${engineTorrentStats}
					`),
					database.execute<{
						name: string;
						seeds: number;
						seen_at: string;
						total: Numeric;
					}>(sql`
						WITH ${libraryCte(presets)}
						SELECT name, seeds, ${iso(sql`last_seen_at`)} AS seen_at,
							count(*) OVER () AS total
						FROM library
						WHERE seeds <= ${RARE_MAX_SEEDS}
						ORDER BY seeds, last_seen_at DESC, info_hash
						LIMIT 1
					`),
					first<{ count: Numeric; size: NullableNumeric }>(sql`
						SELECT count(*) AS count, sum(size) AS size FROM ${torrents}
					`),
				]);

			function slicesOf<K extends string>(dimension: string): Slice<K>[] {
				return slices
					.filter((row) => row.dimension === dimension)
					.map((row) => ({
						key: row.key as K,
						count: Number(row.count),
						sizeBytes: Number(row.size ?? 0),
					}));
			}
			const total = slices.find((row) => row.dimension === null);
			const rarest = rare[0];

			return {
				count: Number(total?.count ?? 0),
				sizeBytes: Number(total?.size ?? 0),
				byKind: slicesOf<LibraryKind>("kind"),
				byResolution: slicesOf<LibraryResolution>("resolution"),
				byHdr: slicesOf<LibraryHdr>("hdr"),
				byTracker: slicesOf<LibraryTracker>("tracker"),
				largest,
				mostUploaded,
				uploadsSince: facts?.since ?? null,
				rare: {
					count: Number(rarest?.total ?? 0),
					rarest: rarest
						? {
								name: rarest.name,
								seeds: rarest.seeds,
								seenAt: rarest.seen_at,
							}
						: null,
				},
				catalog: {
					count: Number(catalog?.count ?? 0),
					sizeBytes: Number(catalog?.size ?? 0),
				},
			};
		},

		async disk({ timezone, now }) {
			const nowIso = now.toISOString();
			const [days, facts] = await Promise.all([
				database.execute<{ date: string; free: Numeric }>(sql`
					SELECT DISTINCT ON (day) day::text AS date, free_space_bytes AS free
					FROM (
						SELECT (hour AT TIME ZONE ${timezone}::text)::date AS day, hour, free_space_bytes
						FROM ${transferHourlyStats}
						WHERE hour >= ${nowIso}::timestamptz - make_interval(days => ${DISK_CHART_DAYS}::int)
							AND free_space_bytes IS NOT NULL
					) h
					ORDER BY day, hour DESC
				`),
				first<{
					since: string | null;
					slope: NullableNumeric;
					span: NullableNumeric;
					latest: NullableNumeric;
				}>(sql`
					SELECT
						(SELECT ${iso(sql`min(hour)`)} FROM ${transferHourlyStats}
							WHERE free_space_bytes IS NOT NULL) AS since,
						regr_slope(free_space_bytes, extract(epoch FROM hour) / 86400) AS slope,
						extract(epoch FROM max(hour) - min(hour)) / 86400 AS span,
						(array_agg(free_space_bytes ORDER BY hour DESC))[1] AS latest
					FROM ${transferHourlyStats}
					WHERE hour >= ${nowIso}::timestamptz - make_interval(days => ${DISK_TREND_DAYS}::int)
						AND free_space_bytes IS NOT NULL
				`),
			]);
			const slope = num(facts?.slope ?? null);
			return {
				days: days.map((row) => ({
					date: row.date,
					freeBytes: Number(row.free),
				})),
				since: facts?.since ?? null,
				trend:
					slope === null
						? null
						: { bytesPerDay: slope, spanDays: Number(facts?.span ?? 0) },
				latestFreeBytes: num(facts?.latest ?? null),
			};
		},

		async waiting(now) {
			const [facts, waits, longest] = await Promise.all([
				first<{
					fulfilled: Numeric;
					updates: Numeric;
					waiting_now: Numeric;
					median_download: NullableNumeric;
				}>(sql`
					WITH started AS MATERIALIZED (
						SELECT title_id, topic_url, created_at
						FROM ${titleWatchEvents}
						WHERE kind = 'download-started'
					),
					downloads AS (
						SELECT extract(epoch FROM done.created_at - max(started.created_at)) AS seconds
						FROM ${titleWatchEvents} done
						JOIN started
							ON started.title_id = done.title_id
							AND started.topic_url = done.topic_url
							AND started.created_at <= done.created_at
						WHERE done.kind = 'downloaded'
						GROUP BY done.id
					)
					SELECT
						(SELECT count(DISTINCT title_id) FROM started) AS fulfilled,
						(SELECT count(*) FROM ${titleWatchEvents}
							WHERE kind = 'torrent-updated') AS updates,
						(SELECT count(*) FROM ${titleWatches}
							WHERE watch = 'waiting') AS waiting_now,
						(SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds)
							FROM downloads) AS median_download
				`),
				// Only the search for a waiting Title raises `download-started`.
				first<{
					count: Numeric;
					median: NullableNumeric;
					fastest: { name: string | null; seconds: number } | null;
					slowest: { name: string | null; seconds: number } | null;
				}>(sql`
					WITH waits AS (
						SELECT w.title_name AS name,
							extract(epoch FROM min(e.created_at) - w.created_at)::float8 AS seconds
						FROM ${titleWatches} w
						JOIN ${titleWatchEvents} e
							ON e.title_id = w.title_id
							AND e.kind = 'download-started'
							AND e.created_at >= w.created_at
						WHERE w.source = 'manual'
						GROUP BY w.id
					)
					SELECT
						count(*) AS count,
						percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds) AS median,
						(SELECT to_jsonb(waits) FROM waits ORDER BY seconds LIMIT 1) AS fastest,
						(SELECT to_jsonb(waits) FROM waits ORDER BY seconds DESC LIMIT 1) AS slowest
					FROM waits
				`),
				first<{ name: string | null; seconds: Numeric }>(sql`
					SELECT title_name AS name,
						extract(epoch FROM ${now.toISOString()}::timestamptz - created_at) AS seconds
					FROM ${titleWatches}
					WHERE watch = 'waiting'
					ORDER BY created_at
					LIMIT 1
				`),
			]);
			return {
				fulfilled: Number(facts?.fulfilled ?? 0),
				waitingNow: Number(facts?.waiting_now ?? 0),
				updatesFound: Number(facts?.updates ?? 0),
				medianDownloadSeconds: num(facts?.median_download ?? null),
				waits:
					waits?.fastest && waits.slowest
						? {
								count: Number(waits.count),
								medianSeconds: Number(waits.median),
								fastest: waits.fastest satisfies WaitRecord,
								slowest: waits.slowest satisfies WaitRecord,
							}
						: null,
				longestWaiting: longest
					? { name: longest.name, seconds: Number(longest.seconds) }
					: null,
			};
		},

		async workers() {
			const rows = await database.execute<{
				worker_id: string;
				runs: Numeric;
				succeeded: Numeric;
				average: NullableNumeric;
				recent: {
					startedAt: string;
					succeeded: boolean;
					error: string | null;
				}[];
			}>(sql`
				WITH runs AS (
					SELECT worker_id, status, started_at, finished_at, error,
						row_number() OVER (PARTITION BY worker_id ORDER BY started_at DESC) AS age
					FROM ${workerRuns}
					WHERE status <> 'running'
				)
				SELECT
					worker_id,
					count(*) AS runs,
					count(*) FILTER (WHERE status = 'succeeded') AS succeeded,
					avg(extract(epoch FROM finished_at - started_at))
						FILTER (WHERE status = 'succeeded') AS average,
					jsonb_agg(
						jsonb_build_object(
							'startedAt', ${iso(sql`started_at`)},
							'succeeded', status = 'succeeded',
							'error', error
						) ORDER BY started_at
					) FILTER (WHERE age <= ${RECENT_RUNS}) AS recent
				FROM runs
				GROUP BY worker_id
				ORDER BY worker_id
			`);
			return rows.map((row) => ({
				workerId: row.worker_id,
				runs: Number(row.runs),
				succeeded: Number(row.succeeded),
				averageSeconds: num(row.average),
				recent: row.recent,
			}));
		},

		async peakSpeeds() {
			const [peakDownloadSpeed, peakUploadSpeed] = await Promise.all([
				peakSpeed("max_download_speed"),
				peakSpeed("max_upload_speed"),
			]);
			return { peakDownloadSpeed, peakUploadSpeed };
		},

		async averageFilmBytes(presets) {
			const row = await first<{ average: NullableNumeric }>(sql`
				WITH ${libraryCte(presets)}
				SELECT avg(size_bytes) AS average FROM library
				WHERE kind = 'films' AND size_bytes > 0
			`);
			const average = num(row?.average ?? null);
			return average === null ? null : Math.round(average);
		},
	};
}
