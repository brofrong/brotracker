import {
	addDays,
	bucketRanges,
	daySpan,
	granularityFor,
	localDate,
	localTimestamp,
} from "./periods";
import type {
	AutomationReport,
	Counters,
	DatedValue,
	DiskForecast,
	DiskReport,
	HourCell,
	HourTotals,
	LibraryReport,
	RecordsReport,
	SpeedRange,
	SpeedTotals,
	StatsDeps,
	TrafficReport,
} from "./stats.types";

export const MIN_FORECAST_DAYS = 3;
/** Beyond ten years the answer is "not soon", not a date. */
const MAX_FORECAST_DAYS = 3650;

const NO_COUNTERS: Counters = { downloadedBytes: 0, uploadedBytes: 0 };

function ratioOf(counters: Counters): number | null {
	return counters.downloadedBytes > 0
		? counters.uploadedBytes / counters.downloadedBytes
		: null;
}

function withRatio(counters: Counters) {
	return { ...counters, ratio: ratioOf(counters) };
}

/** Traffic between two readings; null when one is missing or the counters were reset. */
export function traffic(
	before: Counters | null | undefined,
	after: Counters | null | undefined,
): Counters | null {
	if (!before || !after) {
		return null;
	}
	const downloadedBytes = after.downloadedBytes - before.downloadedBytes;
	const uploadedBytes = after.uploadedBytes - before.uploadedBytes;
	return downloadedBytes < 0 || uploadedBytes < 0
		? null
		: { downloadedBytes, uploadedBytes };
}

/**
 * Traffic along a run of readings. After a counter reset only the step across it
 * is lost, not the whole period.
 */
function trafficAcross(readings: Counters[]): Counters | null {
	const steps = readings
		.slice(1)
		.map((reading, index) => traffic(readings[index], reading))
		.filter((step) => step !== null);
	return steps.length > 0
		? steps.reduce((sum, step) => ({
				downloadedBytes: sum.downloadedBytes + step.downloadedBytes,
				uploadedBytes: sum.uploadedBytes + step.uploadedBytes,
			}))
		: null;
}

function toSpeedRange(totals: SpeedTotals | undefined): SpeedRange | null {
	if (
		!totals ||
		totals.samples === 0 ||
		totals.min === null ||
		totals.max === null
	) {
		return null;
	}
	return {
		min: totals.min,
		avg: Math.round(totals.sum / totals.samples),
		max: totals.max,
	};
}

function toHourCell(totals: HourTotals): HourCell {
	return {
		weekday: totals.weekday,
		hour: totals.hour,
		downloadSpeed: Math.round(totals.sumDownloadSpeed / totals.samples),
		uploadSpeed: Math.round(totals.sumUploadSpeed / totals.samples),
	};
}

/** The hour of day with the highest average speed, both directions together. */
export function findBusiestHour(
	hours: HourTotals[],
): TrafficReport["busiestHour"] {
	const byHour = new Map<number, { sum: number; samples: number }>();
	for (const cell of hours) {
		const total = byHour.get(cell.hour) ?? { sum: 0, samples: 0 };
		total.sum += cell.sumDownloadSpeed + cell.sumUploadSpeed;
		total.samples += cell.samples;
		byHour.set(cell.hour, total);
	}
	let best: TrafficReport["busiestHour"] = null;
	for (const [hour, { sum, samples }] of byHour) {
		const averageSpeed = Math.round(sum / samples);
		if (averageSpeed > (best?.averageSpeed ?? 0)) {
			best = { hour, averageSpeed };
		}
	}
	return best;
}

export function forecastDisk(
	freeBytes: number | null,
	trend: { bytesPerDay: number; spanDays: number } | null,
	today: string,
): DiskForecast {
	if (freeBytes === null || !trend || trend.spanDays < MIN_FORECAST_DAYS) {
		return { kind: "collecting" };
	}
	const basedOnDays = Math.round(trend.spanDays);
	const bytesPerDay = -trend.bytesPerDay;
	const days = bytesPerDay > 0 ? freeBytes / bytesPerDay : Infinity;
	if (days > MAX_FORECAST_DAYS) {
		return { kind: "stable", basedOnDays };
	}
	return {
		kind: "fills",
		days: Math.floor(days),
		date: addDays(today, Math.floor(days)),
		bytesPerDay: Math.round(bytesPerDay),
		basedOnDays,
	};
}

type DayTraffic = { date: string; traffic: Counters | null };

export function bestDay(
	days: DayTraffic[],
	direction: keyof Counters,
): DatedValue | null {
	let best: DatedValue | null = null;
	for (const day of days) {
		const value = day.traffic?.[direction] ?? 0;
		if (value > (best?.value ?? 0)) {
			best = { date: day.date, value };
		}
	}
	return best;
}

/** An unrecorded day breaks the streak: nothing proves it had uploads. */
export function longestUploadStreak(
	days: DayTraffic[],
): RecordsReport["uploadStreak"] {
	let best: RecordsReport["uploadStreak"] = null;
	let from: string | null = null;
	for (const day of days) {
		if ((day.traffic?.uploadedBytes ?? 0) === 0) {
			from = null;
			continue;
		}
		from ??= day.date;
		const length = daySpan(from, day.date);
		if (length > (best?.days ?? 0)) {
			best = { days: length, from, to: day.date };
		}
	}
	return best;
}

export function createStats(deps: StatsDeps) {
	const { repo } = deps;

	return {
		/** `from: null` means since the first record. `to` never goes past today. */
		async traffic(input: {
			from: string | null;
			to: string | null;
			timezone: string;
		}): Promise<TrafficReport> {
			const { timezone } = input;
			const now = deps.now();
			const today = localDate(now, timezone);
			const to = input.to && input.to < today ? input.to : today;

			const start = await repo.recordingStart(timezone);
			const firstRecorded = [start.firstDay, start.firstHourlyDay]
				.filter((day) => day !== null)
				.sort()[0];
			const requested = input.from ?? firstRecorded ?? to;
			const from = requested < to ? requested : to;

			const granularity = granularityFor(from, to);
			const ranges = bucketRanges(from, to, granularity);
			const span = daySpan(from, to);

			// The previous period covers as much time as this one has so far, so an
			// unfinished today isn't compared with a whole day.
			const nowLocal = localTimestamp(now, timezone);
			const endOfPeriod = `${addDays(to, 1)} 00:00:00`;
			const effectiveEnd = nowLocal < endOfPeriod ? nowLocal : endOfPeriod;
			const previousEnd = `${addDays(effectiveEnd.slice(0, 10), -span)} ${effectiveEnd.slice(11)}`;

			// Every midnight of the period, not just the bucket edges: a month whose
			// first day was missed still knows the rest of its days. Nothing can be
			// known before the first record, so those days aren't asked for.
			const firstAsked =
				firstRecorded && firstRecorded > from ? firstRecorded : from;
			const midnights = [
				...bucketRanges(firstAsked, to, "day").map((day) => day.start),
				addDays(to, 1),
			];

			const [readings, allTime, speeds, hours] = await Promise.all([
				repo.countersAt({
					moments: [...midnights, addDays(from, -span), previousEnd],
					timezone,
					now,
				}),
				repo.latestCounters(),
				repo.speeds({ from, to, timezone, granularity }),
				repo.hours({ from, to, timezone }),
			]);

			const known = midnights.flatMap((date, index) => {
				const counters = readings[index];
				return counters ? [{ date, counters }] : [];
			});
			const buckets = ranges.map((range) => {
				const end = addDays(range.end, 1);
				const inside = known.filter(
					({ date }) => date >= range.start && date <= end,
				);
				const first = inside[0];
				const last = inside.at(-1);
				const moved = trafficAcross(inside.map(({ counters }) => counters));
				const speed = speeds.get(range.start);
				return {
					...range,
					downloadedBytes: moved?.downloadedBytes ?? null,
					uploadedBytes: moved?.uploadedBytes ?? null,
					isPartial:
						moved !== null &&
						(first?.date !== range.start || last?.date !== end),
					ratio:
						last && last.date > range.start ? ratioOf(last.counters) : null,
					downloadSpeed: toSpeedRange(speed?.download),
					uploadSpeed: toSpeedRange(speed?.upload),
				};
			});

			const total = trafficAcross(known.map(({ counters }) => counters));
			const assigned = buckets.reduce<Counters>(
				(sum, bucket) => ({
					downloadedBytes: sum.downloadedBytes + (bucket.downloadedBytes ?? 0),
					uploadedBytes: sum.uploadedBytes + (bucket.uploadedBytes ?? 0),
				}),
				NO_COUNTERS,
			);

			return {
				from,
				to,
				granularity,
				buckets,
				totals: total && withRatio(total),
				previous: traffic(
					readings[midnights.length],
					readings[midnights.length + 1],
				),
				unassigned: (total && traffic(assigned, total)) ?? NO_COUNTERS,
				allTime: allTime && withRatio(allTime),
				hours: hours.map(toHourCell),
				busiestHour: findBusiestHour(hours),
				hourlySince: start.firstHour,
				recordedSince: start.firstDay,
			};
		},

		async library(): Promise<LibraryReport> {
			return repo.library(await deps.loadPresets());
		},

		async disk(input: { timezone: string }): Promise<DiskReport> {
			const [space, history] = await Promise.all([
				deps.diskSpace(),
				repo.disk({ timezone: input.timezone, now: deps.now() }),
			]);
			const freeBytes = space?.freeBytes ?? history.latestFreeBytes;
			return {
				freeBytes,
				totalBytes: space?.totalBytes ?? null,
				days: history.days,
				since: history.since,
				forecast: forecastDisk(
					freeBytes,
					history.trend,
					localDate(deps.now(), input.timezone),
				),
			};
		},

		async automation(): Promise<AutomationReport> {
			const [waiting, workers] = await Promise.all([
				repo.waiting(deps.now()),
				repo.workers(),
			]);
			return { ...waiting, workers };
		},

		async records(input: { timezone: string }): Promise<RecordsReport> {
			const { timezone } = input;
			const now = deps.now();
			const [start, peaks, allTime, filmBytes] = await Promise.all([
				repo.recordingStart(timezone),
				repo.peakSpeeds(),
				repo.latestCounters(),
				deps.loadPresets().then((presets) => repo.averageFilmBytes(presets)),
			]);

			const days: DayTraffic[] = [];
			if (start.firstDay) {
				const ranges = bucketRanges(
					start.firstDay,
					localDate(now, timezone),
					"day",
				);
				const readings = await repo.countersAt({
					moments: [
						...ranges.map((range) => range.start),
						addDays(localDate(now, timezone), 1),
					],
					timezone,
					now,
				});
				for (const [index, range] of ranges.entries()) {
					days.push({
						date: range.start,
						traffic: traffic(readings[index], readings[index + 1]),
					});
				}
			}

			return {
				bestDownloadDay: bestDay(days, "downloadedBytes"),
				bestUploadDay: bestDay(days, "uploadedBytes"),
				...peaks,
				uploadStreak: longestUploadStreak(days),
				uploadedInFilms:
					allTime && filmBytes
						? {
								count: Math.floor(allTime.uploadedBytes / filmBytes),
								filmBytes,
							}
						: null,
			};
		},
	};
}

export type Stats = ReturnType<typeof createStats>;
