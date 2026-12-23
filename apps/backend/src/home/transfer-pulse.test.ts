import { describe, expect, test } from "bun:test";

import { EngineUnavailableError } from "../engine/engine.types";
import { createTransferPulse, type TransferPulseDeps } from "./transfer-pulse";

const today = { downloadedBytes: 500, uploadedBytes: 100 };
const speeds = [
	{ t: "2026-12-23T12:00:00.000Z", downloadSpeed: 10, uploadSpeed: 5 },
];

function pulse(extra: Partial<TransferPulseDeps> = {}) {
	return createTransferPulse({
		getSpeeds: async () => ({ downloadSpeed: 1000, uploadSpeed: 200 }),
		listStates: async () => [
			"downloading",
			"stalled",
			"metadata",
			"seeding",
			"completed",
			"paused",
			"error",
		],
		getToday: async () => today,
		getRecentSpeeds: async () => speeds,
		...extra,
	});
}

describe("createTransferPulse", () => {
	test("reports speed, active transfers, today's traffic and the recent line", async () => {
		expect(await pulse()()).toEqual({
			live: {
				downloadSpeed: 1000,
				uploadSpeed: 200,
				downloading: 3,
				seeding: 1,
			},
			today,
			recentSpeeds: speeds,
		});
	});

	test("keeps today's traffic when the engine is down", async () => {
		const down = async () => {
			throw new EngineUnavailableError();
		};
		expect(await pulse({ getSpeeds: down, listStates: down })()).toEqual({
			live: null,
			today,
			recentSpeeds: speeds,
		});
	});

	test("history that fails to load doesn't hide the live numbers", async () => {
		const broken = async () => {
			throw new Error("db down");
		};
		const result = await pulse({
			getToday: broken,
			getRecentSpeeds: broken,
		})();
		expect(result.live?.downloadSpeed).toBe(1000);
		expect(result.today).toBeNull();
		expect(result.recentSpeeds).toEqual([]);
	});

	test("an engine error other than being down is not hidden", async () => {
		await expect(
			pulse({
				getSpeeds: async () => {
					throw new Error("bug");
				},
			})(),
		).rejects.toThrow("bug");
	});
});
