"use client";

import {
	SegmentedControl,
	SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { useTranslation } from "react-i18next";

import type { AppLocale } from "#/shared/i18n/locale";
import { useLocale } from "#/shared/i18n/locale-provider";

export function LocaleToggle() {
	const { locale, setLocale } = useLocale();
	const { t } = useTranslation("settings");

	return (
		<SegmentedControl
			label={t("appearance.locale.label")}
			layout="fill"
			value={locale}
			onChange={(value) => setLocale(value as AppLocale)}
		>
			<SegmentedControlItem value="ru" label={t("appearance.locale.ru")} />
			<SegmentedControlItem value="en" label={t("appearance.locale.en")} />
		</SegmentedControl>
	);
}
