"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Collapsible, CollapsibleGroup } from "@astryxdesign/core/Collapsible";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";

import { useWorkerRuns } from "./use-workers";
import {
	formatRunDuration,
	formatWhen,
	logText,
	problemLines,
	RUN_STATUS_VARIANT,
	type WorkerRun,
} from "./worker-view";

const PAGE_SIZE = 10;

function RunRow({ run }: { run: WorkerRun }) {
	const { t } = useTranslation("workers");
	const { t: tCommon } = useTranslation("common");
	const { bcp47 } = useLocale();
	const statusLabel = t(`runStatus.${run.status}`);

	return (
		<HStack gap={3} vAlign="center">
			<StatusDot
				isPulsing={run.status === "running"}
				label={statusLabel}
				variant={RUN_STATUS_VARIANT[run.status]}
			/>
			<VStack gap={0}>
				<Text type="label">
					{formatWhen(run.startedAt, bcp47) ?? tCommon("emDash")}
				</Text>
				<Text type="supporting">
					{t("history.meta", {
						status: statusLabel,
						trigger: t(`trigger.${run.trigger}`),
						duration: formatRunDuration(run.startedAt, run.finishedAt, tCommon),
					})}
				</Text>
			</VStack>
		</HStack>
	);
}

function RunDetails({ run }: { run: WorkerRun }) {
	const { t } = useTranslation("workers");
	const { bcp47 } = useLocale();

	return (
		<VStack gap={3} width="100%">
			{run.error ? (
				<Banner
					description={run.error}
					status="error"
					title={t("history.runFailed")}
				/>
			) : null}
			{run.summary ? <Text>{run.summary}</Text> : null}
			{run.log.length > 0 ? (
				<CodeBlock
					code={logText(run.log, bcp47)}
					hasLanguageLabel={false}
					highlightLines={problemLines(run.log)}
					isWrapped
					maxHeight={360}
					size="sm"
					title={t("log.title")}
					width="100%"
				/>
			) : (
				<Text type="supporting">{t("log.empty")}</Text>
			)}
		</VStack>
	);
}

/** Runs, newest first; each row opens its own log in place. */
export function RunHistory({ workerId }: { workerId: string }) {
	const { t } = useTranslation("workers");
	const runsQuery = useWorkerRuns(workerId);
	const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
	/** `null` until the first click: the newest run stays open, also when a new one starts. */
	const [openRunId, setOpenRunId] = useState<string | null>(null);
	const runs = runsQuery.data;

	return (
		<VStack gap={3} width="100%">
			<Heading level={3}>{t("history.title")}</Heading>

			{runsQuery.isLoading ? <Spinner label={t("history.loading")} /> : null}

			{runsQuery.isError ? (
				<Banner
					description={runsQuery.error.message}
					status="error"
					title={t("history.loadFailed")}
				/>
			) : null}

			{runs?.length === 0 ? (
				<EmptyState
					description={t("history.emptyDescription")}
					title={t("history.emptyTitle")}
				/>
			) : null}

			{runs && runs.length > 0 ? (
				<CollapsibleGroup
					hasDividers
					onChange={(value) => setOpenRunId(String(value))}
					type="single"
					value={openRunId ?? runs[0]?.id ?? ""}
				>
					{runs.slice(0, visibleCount).map((run) => (
						<Collapsible
							key={run.id}
							trigger={<RunRow run={run} />}
							value={run.id}
						>
							<RunDetails run={run} />
						</Collapsible>
					))}
				</CollapsibleGroup>
			) : null}

			{runs && runs.length > visibleCount ? (
				<HStack>
					<Button
						label={t("history.showMore")}
						onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
						variant="ghost"
					/>
				</HStack>
			) : null}
		</VStack>
	);
}
