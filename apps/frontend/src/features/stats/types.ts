import type { AppRouter } from "@brotracker/backend/appRouter";
import type { inferRouterOutputs } from "@trpc/server";

type StatsOutputs = inferRouterOutputs<AppRouter>["stats"];

export type TrafficReport = StatsOutputs["traffic"];
export type TrafficBucket = TrafficReport["buckets"][number];
export type HourCell = TrafficReport["hours"][number];
export type Granularity = TrafficReport["granularity"];
export type LibraryReport = StatsOutputs["library"];
export type LibraryTorrent = LibraryReport["largest"][number];
export type DiskReport = StatsOutputs["disk"];
export type AutomationReport = StatsOutputs["automation"];
export type WorkerReliability = AutomationReport["workers"][number];
export type RecordsReport = StatsOutputs["records"];
