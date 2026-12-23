"use client";

import { Heading } from "@astryxdesign/core/Heading";
import { Section } from "@astryxdesign/core/Section";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useTranslation } from "react-i18next";

import { AutomationSection } from "./automation-section";
import { DiskSection } from "./disk-section";
import { LibrarySection } from "./library-section";
import { RecordsSection } from "./records-section";
import { TrafficSection } from "./traffic-section";

export function StatsPage() {
	const { t } = useTranslation("stats");
	return (
		<Section>
			<VStack gap={8} width="100%">
				<VStack gap={2} width="100%">
					<Heading level={1}>{t("title")}</Heading>
					<Text type="supporting">{t("description")}</Text>
				</VStack>
				<TrafficSection />
				<LibrarySection />
				<DiskSection />
				<AutomationSection />
				<RecordsSection />
			</VStack>
		</Section>
	);
}
