"use client";

import { HStack } from "@astryxdesign/core/Stack";
import { StatusDot, type StatusDotVariant } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { useTranslation } from "react-i18next";

import type { ConnectionStatus } from "./connection-status";

const VARIANT: Record<ConnectionStatus, StatusDotVariant> = {
	checking: "accent",
	connected: "success",
	failed: "error",
	ready: "accent",
	disabled: "neutral",
	notConfigured: "warning",
	unknown: "neutral",
};

/** Dot only, for tight places. `name` says whose status it is. */
export function ConnectionDot({
	status,
	name,
}: {
	status: ConnectionStatus;
	name: string;
}) {
	const { t } = useTranslation("settings");
	const label = `${name}: ${t(`connection.status.${status}`)}`;
	return (
		<StatusDot
			label={label}
			tooltip={label}
			variant={VARIANT[status]}
			isPulsing={status === "checking"}
		/>
	);
}

export function ConnectionStatusLabel({
	status,
}: {
	status: ConnectionStatus;
}) {
	const { t } = useTranslation("settings");
	const label = t(`connection.status.${status}`);
	return (
		<HStack gap={2} vAlign="center">
			<StatusDot
				aria-hidden
				label={label}
				variant={VARIANT[status]}
				isPulsing={status === "checking"}
			/>
			<Text type="label">{label}</Text>
		</HStack>
	);
}
