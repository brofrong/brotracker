// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useSettingsDraft } from "./use-settings-draft";

type Data = { name: string; proxy: string | null };
const toDraft = (data: Data) => ({
	name: data.name,
	proxy: data.proxy ?? "",
});

function setup(initial: Data | undefined) {
	return renderHook(({ data }) => useSettingsDraft(data, toDraft), {
		initialProps: { data: initial },
	});
}

describe("useSettingsDraft", () => {
	it("starts from the saved value and is clean", () => {
		const { result } = setup({ name: "a", proxy: null });
		expect(result.current.draft).toEqual({ name: "a", proxy: "" });
		expect(result.current.isDirty).toBe(false);
	});

	it("has no draft until the settings load", () => {
		const { result, rerender } = setup(undefined);
		expect(result.current.draft).toBeNull();
		expect(result.current.isDirty).toBe(false);
		rerender({ data: { name: "a", proxy: null } });
		expect(result.current.draft?.name).toBe("a");
	});

	it("is dirty only while the draft differs from the saved value", () => {
		const { result } = setup({ name: "a", proxy: null });
		act(() => result.current.update({ name: "b" }));
		expect(result.current.isDirty).toBe(true);
		act(() => result.current.update((draft) => ({ ...draft, name: "a" })));
		expect(result.current.isDirty).toBe(false);
	});

	it("keeps several changes made at once", () => {
		const { result } = setup({ name: "a", proxy: null });
		act(() => {
			result.current.update({ name: "b" });
			result.current.update({ proxy: "p" });
		});
		expect(result.current.draft).toEqual({ name: "b", proxy: "p" });
	});

	it("goes back to the saved value on reset", () => {
		const { result } = setup({ name: "a", proxy: null });
		act(() => result.current.update({ name: "b" }));
		act(() => result.current.reset());
		expect(result.current.draft?.name).toBe("a");
		expect(result.current.isDirty).toBe(false);
	});

	it("shows a new saved value instead of old edits", () => {
		const { result, rerender } = setup({ name: "a", proxy: null });
		act(() => result.current.update({ name: "b" }));
		rerender({ data: { name: "c", proxy: null } });
		expect(result.current.draft?.name).toBe("c");
		expect(result.current.isDirty).toBe(false);
	});
});
