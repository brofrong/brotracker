"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { PlugZap } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";

import type { ConnectionCheck, ConnectionStatus } from "./connection-status";
import { ConnectionStatusLabel } from "./connection-status-label";
import { SettingsPanel } from "./settings-page";
import { TrackerDiagnostics } from "./tracker-diagnostics";
import type { useConnectionCheck } from "./use-connection-check";

/** Status and the time of the last check, if there was one. */
export function ConnectionSummary({
	status,
	check,
}: {
	status: ConnectionStatus;
	check: ConnectionCheck | null;
}) {
	const { t } = useTranslation("settings");
	const { bcp47 } = useLocale();
	return (
		<VStack gap={1}>
			<ConnectionStatusLabel status={status} />
			{check ? (
				<Text type="supporting">
					{t("connection.checkedAt", {
						time: new Date(check.checkedAt).toLocaleTimeString(bcp47, {
							hour: "2-digit",
							minute: "2-digit",
						}),
					})}
				</Text>
			) : null}
		</VStack>
	);
}

/** State of the connection to a provider, and the check with its details. */
export function ConnectionPanel({
	status,
	connection,
	canCheck,
	cannotCheckReason,
	isBusy,
	isDirty,
}: {
	status: ConnectionStatus;
	connection: ReturnType<typeof useConnectionCheck>;
	/** Something is saved that can be checked. */
	canCheck: boolean;
	cannotCheckReason: string;
	isBusy: boolean;
	isDirty: boolean;
}) {
	const { t } = useTranslation(["settings", "common"]);
	const { check, isChecking, run } = connection;

	return (
		<SettingsPanel title={t("connection.title")}>
			<ConnectionSummary status={status} check={check} />

			{check?.error ? <Banner status="error" title={check.error} /> : null}
			{check?.diagnostics ? (
				<TrackerDiagnostics result={check.diagnostics} />
			) : null}

			<HStack>
				<Button
					icon={<PlugZap size={16} />}
					isDisabled={!canCheck || isBusy || isChecking}
					isLoading={isChecking}
					label={t("test", { ns: "common" })}
					onClick={run}
					type="button"
					variant="secondary"
				/>
			</HStack>
			<Text type="supporting">
				{!canCheck
					? cannotCheckReason
					: isDirty
						? t("connection.savedOnly")
						: t("connection.checkHint")}
			</Text>
		</SettingsPanel>
	);
}
