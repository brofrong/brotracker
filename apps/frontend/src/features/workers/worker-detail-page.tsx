"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useNavigate } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { useTranslation } from "react-i18next";

import { RunHistory } from "./run-history";
import { useWorker } from "./use-workers";
import { RunWorkerButton, useWorkerText, WorkerFacts } from "./worker-summary";
import type { Worker } from "./worker-view";

function WorkerOverview({ worker }: { worker: Worker }) {
	const { name, description } = useWorkerText(worker);

	return (
		<Card elevation="low" padding={5} width="100%">
			<VStack gap={4} width="100%">
				<VStack gap={1} width="100%">
					<Heading level={1}>{name}</Heading>
					<Text type="supporting">{description}</Text>
				</VStack>
				<WorkerFacts worker={worker} />
				<HStack>
					<RunWorkerButton variant="primary" worker={worker} />
				</HStack>
			</VStack>
		</Card>
	);
}

/** Settings subpage: it fills whatever width the settings layout gives it. */
export function WorkerDetailPage({
	id,
	hasBackLink,
}: {
	id: string;
	/** Off where the settings layout already has a back bar above the page. */
	hasBackLink: boolean;
}) {
	const { t } = useTranslation("workers");
	const navigate = useNavigate();
	const workerQuery = useWorker(id);
	const worker = workerQuery.data;

	return (
		<VStack gap={4} width="100%">
			{hasBackLink ? (
				<HStack>
					<Button
						icon={<ChevronLeft aria-hidden size={16} />}
						label={t("detail.back")}
						onClick={() => void navigate({ to: "/settings/workers" })}
						variant="ghost"
					/>
				</HStack>
			) : null}

			{workerQuery.isLoading ? <Spinner label={t("detail.loading")} /> : null}

			{workerQuery.isError ? (
				<Banner
					description={workerQuery.error.message}
					status="error"
					title={t("detail.loadFailed")}
				/>
			) : null}

			{worker ? (
				<>
					<WorkerOverview worker={worker} />
					<Card elevation="low" padding={5} width="100%">
						<RunHistory workerId={id} />
					</Card>
				</>
			) : null}
		</VStack>
	);
}
