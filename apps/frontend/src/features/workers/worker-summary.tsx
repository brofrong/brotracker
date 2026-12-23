"use client";

import { Button } from "@astryxdesign/core/Button";
import {
	MetadataList,
	MetadataListItem,
} from "@astryxdesign/core/MetadataList";
import { HStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { Play } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";

import { useRunWorker } from "./use-workers";
import {
	formatRunDuration,
	formatWhen,
	isNextRunDue,
	RUN_STATUS_VARIANT,
	type Worker,
} from "./worker-view";

/** Name and description by worker id; an unknown worker keeps the server's text. */
export function useWorkerText(
	worker: Pick<Worker, "id" | "name" | "description">,
) {
	const { t } = useTranslation("workers");
	return {
		name: t(`items.${worker.id}.name`, { defaultValue: worker.name }),
		description: t(`items.${worker.id}.description`, {
			defaultValue: worker.description,
		}),
	};
}

export function RunWorkerButton({
	worker,
	variant = "secondary",
}: {
	worker: Worker;
	variant?: "primary" | "secondary";
}) {
	const { t } = useTranslation("workers");
	const { isStarted, run } = useRunWorker(worker.id);
	const isRunning = isStarted || worker.status === "running";

	return (
		<Button
			icon={<Play aria-hidden size={16} />}
			isDisabled={isRunning}
			isLoading={isRunning}
			label={isRunning ? t("status.running") : t("run.action")}
			onClick={run}
			variant={variant}
		/>
	);
}

/** Status, last run and next run of one worker. */
export function WorkerFacts({ worker }: { worker: Worker }) {
	const { t } = useTranslation("workers");
	const { t: tCommon } = useTranslation("common");
	const { bcp47 } = useLocale();
	const { lastRun, nextRunAt } = worker;
	const isRunning = worker.status === "running";
	const emDash = tCommon("emDash");

	return (
		<MetadataList>
			<MetadataListItem label={t("facts.status")}>
				<HStack gap={2} vAlign="center">
					<StatusDot
						isPulsing={isRunning}
						label={t(`status.${worker.status}`)}
						variant={isRunning ? "accent" : "neutral"}
					/>
					<Text>{t(`status.${worker.status}`)}</Text>
				</HStack>
			</MetadataListItem>
			<MetadataListItem label={t("facts.lastRun")}>
				{lastRun ? (
					<HStack gap={2} vAlign="center" wrap="wrap">
						<StatusDot
							isPulsing={lastRun.status === "running"}
							label={t(`runStatus.${lastRun.status}`)}
							variant={RUN_STATUS_VARIANT[lastRun.status]}
						/>
						<Text>{formatWhen(lastRun.startedAt, bcp47) ?? emDash}</Text>
						<Text type="supporting">
							{t("facts.lastRunMeta", {
								outcome: t(`runStatus.${lastRun.status}`),
								duration: formatRunDuration(
									lastRun.startedAt,
									lastRun.finishedAt,
									tCommon,
								),
							})}
						</Text>
					</HStack>
				) : (
					<Text>{t("facts.neverRun")}</Text>
				)}
			</MetadataListItem>
			<MetadataListItem label={t("facts.nextRun")}>
				<Text>
					{nextRunAt === null
						? t("facts.noSchedule")
						: isNextRunDue(nextRunAt)
							? t("facts.nextRunSoon")
							: t("facts.nextRunAt", {
									when: formatWhen(nextRunAt, bcp47) ?? emDash,
								})}
				</Text>
			</MetadataListItem>
		</MetadataList>
	);
}
