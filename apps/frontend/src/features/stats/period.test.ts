import type { ISODateString } from "@astryxdesign/core/Calendar";
import { expect, test } from "vitest";

import { localToday, periodRange } from "./period";

test("presets count today as one of their days", () => {
	expect(periodRange({ kind: "preset", preset: "7" }, "2027-01-03")).toEqual({
		from: "2026-12-28",
		to: null,
	});
	expect(periodRange({ kind: "preset", preset: "all" }, "2027-01-03")).toEqual({
		from: null,
		to: null,
	});
});

test("a custom range passes through", () => {
	const range = {
		from: "2026-01-01" as ISODateString,
		to: "2026-02-01" as ISODateString,
	};
	expect(periodRange({ kind: "custom", ...range }, "2027-01-03")).toEqual(
		range,
	);
});

test("today follows the local calendar", () => {
	expect(localToday(new Date(2026, 0, 5, 0, 10))).toBe("2026-01-05");
	expect(localToday(new Date(2026, 0, 5, 23, 50))).toBe("2026-01-05");
});
