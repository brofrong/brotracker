"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Structural widths: the page keeps readable lines on very wide screens. */
const PAGE_WIDTH = 1440;
const ASIDE_WIDTH = 320;

/** Scrolling area, padding and width every settings section shares. */
export function SettingsFrame({
	footer,
	children,
}: {
	footer?: ReactNode;
	children: ReactNode;
}) {
	return (
		<Layout
			height="fill"
			contentWidth={PAGE_WIDTH}
			footer={footer}
			content={<LayoutContent padding={4}>{children}</LayoutContent>}
		/>
	);
}

/**
 * Frame of one settings section: title, groups of settings, an optional side
 * column (`aside`, below the groups when there is no room) and a pinned `footer`.
 */
export function SettingsPage({
	title,
	description,
	headerEnd,
	backLink,
	aside,
	footer,
	children,
}: {
	title: string;
	description: string;
	headerEnd?: ReactNode;
	backLink?: ReactNode;
	aside?: ReactNode;
	footer?: ReactNode;
	children: ReactNode;
}) {
	const hasSideColumn = useMediaQuery("(min-width: 1280px)");
	const main = (
		<VStack gap={4} width="100%">
			{children}
		</VStack>
	);

	return (
		<SettingsFrame footer={footer}>
			<VStack gap={5} width="100%">
				<VStack gap={2} width="100%">
					{backLink}
					<HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
						<VStack gap={1}>
							<Heading level={1}>{title}</Heading>
							<Text color="secondary">{description}</Text>
						</VStack>
						{headerEnd}
					</HStack>
				</VStack>
				{!aside ? (
					main
				) : hasSideColumn ? (
					<HStack gap={4} vAlign="start" width="100%">
						<StackItem size="fill">{main}</StackItem>
						<VStack gap={4} width={ASIDE_WIDTH}>
							{aside}
						</VStack>
					</HStack>
				) : (
					<VStack gap={4} width="100%">
						{main}
						{aside}
					</VStack>
				)}
			</VStack>
		</SettingsFrame>
	);
}

function GroupHeading({
	title,
	description,
}: {
	title: string;
	description?: string;
}) {
	return (
		<VStack gap={1}>
			<Heading level={2}>{title}</Heading>
			{description ? <Text type="supporting">{description}</Text> : null}
		</VStack>
	);
}

/**
 * A group of related settings. Its explanation sits beside the fields when the
 * group is wide enough for both, above them otherwise.
 */
export function SettingsGroup({
	title,
	description,
	children,
}: {
	title: string;
	description?: string;
	children: ReactNode;
}) {
	return (
		<Card elevation="low" padding={5} width="100%">
			<Grid columns={{ minWidth: 300, max: 2 }} gap={5}>
				<GroupHeading title={title} description={description} />
				<VStack gap={4} width="100%">
					{children}
				</VStack>
			</Grid>
		</Card>
	);
}

/** Card with its heading on top, for side columns and full-width content. */
export function SettingsPanel({
	title,
	description,
	headerEnd,
	footer,
	children,
}: {
	title: string;
	description?: string;
	headerEnd?: ReactNode;
	/** Actions, kept at the bottom when cards in a row differ in height. */
	footer?: ReactNode;
	children: ReactNode;
}) {
	return (
		<Card elevation="low" height="100%" padding={5} width="100%">
			<VStack gap={4} height="100%" width="100%">
				<HStack gap={3} hAlign="between" vAlign="start" wrap="wrap">
					<StackItem size="fill">
						<GroupHeading title={title} description={description} />
					</StackItem>
					{headerEnd}
				</HStack>
				<StackItem size="fill">
					<VStack gap={4} width="100%">
						{children}
					</VStack>
				</StackItem>
				{footer}
			</VStack>
		</Card>
	);
}

/** What a section shows instead of its form until the settings load. */
export function SettingsPending({
	error,
	errorTitle,
}: {
	error: { message: string } | null;
	errorTitle: string;
}) {
	const { t } = useTranslation("common");
	return error ? (
		<Banner status="error" title={errorTitle} description={error.message} />
	) : (
		<Spinner label={t("loading")} />
	);
}
