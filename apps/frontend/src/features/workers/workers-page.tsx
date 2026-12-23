"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { useWorkers } from "./use-workers";
import { RunWorkerButton, useWorkerText, WorkerFacts } from "./worker-summary";
import type { Worker } from "./worker-view";

function WorkerCard({ worker }: { worker: Worker }) {
	const { t } = useTranslation("workers");
	const navigate = useNavigate();
	const { name, description } = useWorkerText(worker);

	return (
		<Card elevation="low" height="100%" padding={5} width="100%">
			<VStack gap={4} height="100%" width="100%">
				<VStack gap={1} width="100%">
					<Heading level={3}>{name}</Heading>
					<Text type="supporting">{description}</Text>
				</VStack>
				<StackItem size="fill">
					<WorkerFacts worker={worker} />
				</StackItem>
				<HStack gap={2} wrap="wrap">
					<RunWorkerButton worker={worker} />
					<Button
						label={t("list.openHistory")}
						onClick={() =>
							void navigate({
								to: "/settings/workers/$id",
								params: { id: worker.id },
							})
						}
						variant="ghost"
					/>
				</HStack>
			</VStack>
		</Card>
	);
}

/** Settings section: it fills whatever width the settings layout gives it. */
export function WorkersPage() {
	const { t } = useTranslation("workers");
	const listQuery = useWorkers();
	const workers = listQuery.data;

	return (
		<VStack gap={4} width="100%">
			<VStack gap={1} width="100%">
				<Heading level={2}>{t("list.title")}</Heading>
				<Text type="supporting">{t("list.subtitle")}</Text>
			</VStack>

			{listQuery.isLoading ? <Spinner label={t("list.loading")} /> : null}

			{listQuery.isError ? (
				<Banner
					description={listQuery.error.message}
					status="error"
					title={t("list.loadFailed")}
				/>
			) : null}

			{workers?.length === 0 ? (
				<EmptyState
					description={t("list.emptyDescription")}
					title={t("list.emptyTitle")}
				/>
			) : null}

			{workers && workers.length > 0 ? (
				<Grid columns={{ minWidth: 300 }} gap={4} width="100%">
					{workers.map((worker) => (
						<WorkerCard key={worker.id} worker={worker} />
					))}
				</Grid>
			) : null}
		</VStack>
	);
}
