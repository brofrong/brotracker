import { gte } from "drizzle-orm";

import { db } from "../db/db";
import { transferSnapshots } from "../db/transfer/transfer-snapshot.schema";
import { buildTransferDays } from "./home";
import type { TransferPulse } from "./transfer-pulse";

const DAY_MS = 86_400_000;

/** Today's traffic from two daily snapshots: Home polls this, so it must not read the whole history. */
export async function getTodayTraffic(
	now = new Date(),
): Promise<TransferPulse["today"]> {
	const yesterday = new Date(now.getTime() - DAY_MS).toISOString().slice(0, 10);
	const rows = await db
		.select()
		.from(transferSnapshots)
		.where(gte(transferSnapshots.day, yesterday));
	const [day] = buildTransferDays(rows, 1, now.toISOString().slice(0, 10));
	if (day?.downloadedBytes == null || day.uploadedBytes == null) {
		return null;
	}
	return {
		downloadedBytes: day.downloadedBytes,
		uploadedBytes: day.uploadedBytes,
	};
}
