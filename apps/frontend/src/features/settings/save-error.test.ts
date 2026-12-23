import { describe, expect, it } from "vitest";

import { saveErrorText } from "./save-error";

describe("saveErrorText", () => {
	it("keeps a plain message", () => {
		expect(saveErrorText("No access")).toBe("No access");
		expect(saveErrorText("")).toBeUndefined();
	});

	it("shows only the messages of validation issues, each once", () => {
		const issue = { code: "custom", path: ["presets", 0], message: "Bad path" };
		expect(
			saveErrorText(JSON.stringify([issue, issue, { message: "Too long" }])),
		).toBe("Bad path. Too long");
	});

	it("falls back to the message when it is not a list of issues", () => {
		expect(saveErrorText("[broken")).toBe("[broken");
		expect(saveErrorText("[1]")).toBe("[1]");
	});
});
