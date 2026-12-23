import { describe, expect, it } from "vitest";

import {
	type ConnectionCheck,
	connectionStatus,
	trackerSetup,
} from "./connection-status";

const passed: ConnectionCheck = {
	ok: true,
	checkedAt: 0,
	error: null,
	diagnostics: null,
};
const failed: ConnectionCheck = { ...passed, ok: false, error: "timeout" };

describe("trackerSetup", () => {
	const saved = { enabled: true, proxyUrl: null, password: "secret" };

	it("needs a password only for trackers with accounts", () => {
		const empty = { enabled: true, proxyUrl: null };
		expect(trackerSetup({ credentials: true }, empty)).toBe("notConfigured");
		expect(trackerSetup({ credentials: false }, empty)).toBe("ready");
	});

	it("tells a switched off tracker from a working one", () => {
		expect(trackerSetup({ credentials: true }, saved)).toBe("ready");
		expect(
			trackerSetup({ credentials: true }, { ...saved, enabled: false }),
		).toBe("disabled");
	});

	it("knows nothing until the settings load", () => {
		expect(trackerSetup({ credentials: true }, undefined)).toBeNull();
	});
});

describe("connectionStatus", () => {
	const base = { setup: "ready", check: null, isChecking: false } as const;

	it("does not call an unchecked provider connected", () => {
		expect(connectionStatus(base)).toBe("ready");
	});

	it("shows the result of the last check", () => {
		expect(connectionStatus({ ...base, check: passed })).toBe("connected");
		expect(connectionStatus({ ...base, check: failed })).toBe("failed");
	});

	it("puts a running check first", () => {
		expect(connectionStatus({ ...base, check: failed, isChecking: true })).toBe(
			"checking",
		);
	});

	it("keeps a switched off provider off even after a passed check", () => {
		expect(
			connectionStatus({ ...base, setup: "disabled", check: passed }),
		).toBe("disabled");
		expect(connectionStatus({ ...base, setup: "notConfigured" })).toBe(
			"notConfigured",
		);
	});

	it("is unknown while the settings are not loaded", () => {
		expect(connectionStatus({ ...base, setup: null })).toBe("unknown");
	});
});
