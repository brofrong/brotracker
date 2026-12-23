import { describe, expect, test } from "bun:test";

import { readStoredLog } from "./stored-log";

const line = (message: string) => ({
	ts: "2026-12-23T03:00:00.000Z",
	level: "info" as const,
	message,
});

describe("readStoredLog", () => {
	test("keeps plain lines", () => {
		expect(readStoredLog([line("a"), line("b")])).toEqual([
			line("a"),
			line("b"),
		]);
	});

	test("unwraps appends stored as JSON text, in order", () => {
		expect(
			readStoredLog([
				JSON.stringify([line("a")]),
				line("b"),
				JSON.stringify([line("c")]),
			]),
		).toEqual([line("a"), line("b"), line("c")]);
	});

	test("no log is an empty log", () => {
		expect(readStoredLog(null)).toEqual([]);
	});
});
