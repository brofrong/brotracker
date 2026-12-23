import { createInstance } from "i18next";
import { describe, expect, it } from "vitest";

import en from "./locales/en.json";
import ru from "./locales/ru.json";

const i18n = createInstance();
await i18n.init({ resources: { ru, en }, lng: "ru", defaultNS: "common" });

describe("tracker search counter", () => {
	it("declines «трекер» in Russian", () => {
		const text = (count: number) =>
			i18n.t("trackerSearch.searching", { count, lng: "ru" });

		expect(text(1)).toBe("Идёт поиск по 1 трекеру");
		expect(text(3)).toBe("Идёт поиск по 3 трекерам");
		expect(text(5)).toBe("Идёт поиск по 5 трекерам");
		expect(text(21)).toBe("Идёт поиск по 21 трекеру");
	});

	it("sums up what was found", () => {
		const text = (count: number) =>
			i18n.t("trackerSearch.done", { count, lng: "ru" });

		expect(text(0)).toBe("Ничего не найдено");
		expect(text(1)).toBe("Найдена 1 раздача");
		expect(text(53)).toBe("Найдено 53 раздачи");
		expect(text(68)).toBe("Найдено 68 раздач");
	});

	it("uses singular and plural in English", () => {
		const text = (count: number) =>
			i18n.t("trackerSearch.searching", { count, lng: "en" });

		expect(text(1)).toBe("Searching 1 tracker");
		expect(text(5)).toBe("Searching 5 trackers");
	});
});
