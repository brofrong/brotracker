"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import {
	MetadataList,
	MetadataListItem,
} from "@astryxdesign/core/MetadataList";
import { Section } from "@astryxdesign/core/Section";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { UserRound } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";

import { ageAt } from "./filmography";

const MOBILE_PHOTO_WIDTH = 112;
const DESKTOP_PHOTO_WIDTH = 208;
const BIOGRAPHY_CLAMP_LINES = 5;
const BIOGRAPHY_MAX_WIDTH = 760;

type PersonHeroProps = {
	person: {
		name: string;
		biography: string | null;
		birthday: string | null;
		deathday: string | null;
		placeOfBirth: string | null;
		knownForDepartment: string | null;
		profileUrl: string | null;
	};
	stats: { films: number; tv: number; library: number };
};

function Biography({ text }: { text: string }) {
	const { t } = useTranslation("person");
	const { isMobile } = useAppShellMobile();
	const [isExpanded, setIsExpanded] = useState(false);
	const isLong = text.length > (isMobile ? 220 : 520);
	return (
		<VStack gap={1} hAlign="start" maxWidth={BIOGRAPHY_MAX_WIDTH}>
			<Text
				className="whitespace-pre-line"
				hasTruncateTooltip={false}
				maxLines={isLong && !isExpanded ? BIOGRAPHY_CLAMP_LINES : 0}
			>
				{text}
			</Text>
			{isLong ? (
				<Button
					aria-expanded={isExpanded}
					label={t(isExpanded ? "showLess" : "showMore")}
					onClick={() => setIsExpanded((expanded) => !expanded)}
					size="sm"
					variant="ghost"
				/>
			) : null}
		</VStack>
	);
}

export function PersonHero({ person, stats }: PersonHeroProps) {
	const { t } = useTranslation("person");
	const { bcp47 } = useLocale();
	const { isMobile } = useAppShellMobile();

	const formatDate = (value: string) =>
		new Date(`${value}T00:00:00`).toLocaleDateString(bcp47, {
			day: "numeric",
			month: "long",
			year: "numeric",
		});
	const age = person.birthday
		? ageAt(
				person.birthday,
				person.deathday ?? new Date().toISOString().slice(0, 10),
			)
		: null;
	const withAge = (date: string) =>
		age === null ? date : `${date} (${t("age", { count: age })})`;

	const facts: Array<[string, string | null]> = [
		[
			t("factBorn"),
			person.birthday
				? person.deathday
					? formatDate(person.birthday)
					: withAge(formatDate(person.birthday))
				: null,
		],
		[
			t("factDied"),
			person.deathday ? withAge(formatDate(person.deathday)) : null,
		],
		[t("factPlace"), person.placeOfBirth],
	];
	const filled = facts.filter((fact): fact is [string, string] => !!fact[1]);

	const heading = (
		<VStack gap={2}>
			<Heading level={1} type={isMobile ? undefined : "display-2"}>
				{person.name}
			</Heading>
			<HStack gap={2} vAlign="center" wrap="wrap">
				{person.knownForDepartment ? (
					<Badge
						label={t(`departments.${person.knownForDepartment}`, {
							defaultValue: person.knownForDepartment,
						})}
						variant="teal"
					/>
				) : null}
				<Text hasTabularNumbers>
					{[
						stats.films > 0 ? t("stats.films", { count: stats.films }) : null,
						stats.tv > 0 ? t("stats.tv", { count: stats.tv }) : null,
						stats.library > 0
							? t("stats.library", { count: stats.library })
							: null,
					]
						.filter((part) => part !== null)
						.join(" · ")}
				</Text>
			</HStack>
		</VStack>
	);
	const details = (
		<>
			{filled.length > 0 ? (
				<MetadataList
					columns={isMobile ? "single" : "multi"}
					label={{ position: isMobile ? "start" : "top" }}
				>
					{filled.map(([label, value]) => (
						<MetadataListItem key={label} label={label}>
							{value}
						</MetadataListItem>
					))}
				</MetadataList>
			) : null}
			{person.biography ? <Biography text={person.biography} /> : null}
		</>
	);

	return (
		<Section className="overflow-hidden rounded-xl" padding={isMobile ? 4 : 6}>
			<VStack gap={4} width="100%">
				<HStack
					gap={isMobile ? 3 : 6}
					vAlign={isMobile ? "end" : "start"}
					width="100%"
					wrap="nowrap"
				>
					<VStack
						className="shrink-0"
						width={isMobile ? MOBILE_PHOTO_WIDTH : DESKTOP_PHOTO_WIDTH}
					>
						<AspectRatio
							className="overflow-hidden rounded-lg bg-muted shadow-md"
							fit="cover"
							ratio={2 / 3}
						>
							{person.profileUrl ? (
								<img alt={person.name} src={person.profileUrl} />
							) : (
								<Center height="100%" width="100%">
									<Icon color="secondary" icon={UserRound} size="lg" />
								</Center>
							)}
						</AspectRatio>
					</VStack>
					<StackItem className="min-w-0" size="fill">
						<VStack gap={4} width="100%">
							{heading}
							{isMobile ? null : details}
						</VStack>
					</StackItem>
				</HStack>
				{isMobile ? details : null}
			</VStack>
		</Section>
	);
}
