import type { TrackerDiagnosticsResult } from "./tracker-diagnostics";
import type { TrackerEntry, TrackerSettingsData } from "./tracker-registry";

/** Result of the last connection check, kept until the page is reloaded. */
export type ConnectionCheck = {
	ok: boolean;
	checkedAt: number;
	error: string | null;
	diagnostics: TrackerDiagnosticsResult | null;
};

export type ConnectionStatus =
	| "checking"
	| "notConfigured"
	| "disabled"
	| "failed"
	| "connected"
	/** Set up and switched on, but not checked yet. */
	| "ready"
	/** The settings themselves did not load. */
	| "unknown";

/** What the saved settings say about a provider, before any check. */
export type ProviderSetup = "notConfigured" | "disabled" | "ready";

export function trackerSetup(
	tracker: Pick<TrackerEntry, "credentials">,
	data: TrackerSettingsData | undefined,
): ProviderSetup | null {
	if (!data) {
		return null;
	}
	if (tracker.credentials && !data.password) {
		return "notConfigured";
	}
	return data.enabled ? "ready" : "disabled";
}

export function connectionStatus({
	setup,
	check,
	isChecking,
}: {
	setup: ProviderSetup | null;
	check: ConnectionCheck | null;
	isChecking: boolean;
}): ConnectionStatus {
	if (isChecking) {
		return "checking";
	}
	if (setup === null) {
		return "unknown";
	}
	if (setup !== "ready") {
		return setup;
	}
	if (!check) {
		return "ready";
	}
	return check.ok ? "connected" : "failed";
}
