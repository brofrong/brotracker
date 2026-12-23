import type { ISODateString } from "@astryxdesign/core/Calendar";

export const PERIOD_PRESETS = ["7", "30", "90", "365", "all"] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

export type Period =
	| { kind: "preset"; preset: PeriodPreset }
	| { kind: "custom"; from: ISODateString; to: ISODateString };

export const timezone =
	Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Today on the viewer's calendar (not the UTC one). */
export function localToday(now = new Date()): ISODateString {
	const pad = (value: number) => String(value).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` as ISODateString;
}

/** Null ends are left to the server: the first record and its today. */
export function periodRange(
	period: Period,
	today: string,
): { from: string | null; to: string | null } {
	if (period.kind === "custom") {
		return { from: period.from, to: period.to };
	}
	if (period.preset === "all") {
		return { from: null, to: null };
	}
	const start = new Date(`${today}T00:00:00Z`);
	start.setUTCDate(start.getUTCDate() - Number(period.preset) + 1);
	return { from: start.toISOString().slice(0, 10), to: null };
}
