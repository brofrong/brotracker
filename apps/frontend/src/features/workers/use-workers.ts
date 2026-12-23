import { useToast } from "@astryxdesign/core/Toast";
import {
	useMutation,
	useMutationState,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { trpc } from "#/shared/lib/trpc";

const RUNNING_REFETCH_MS = 2_000;
/** Slow poll, so a scheduled run shows up on an open page. */
const IDLE_REFETCH_MS = 30_000;

/** Workers whose manual run was started in this browser and has not finished yet. */
function useStartedWorkerIds(): string[] {
	return useMutationState({
		filters: {
			mutationKey: trpc.workers.run.mutationKey(),
			status: "pending",
		},
		select: (mutation) =>
			(mutation.state.variables as { workerId: string }).workerId,
	});
}

export function useWorkers() {
	const startedIds = useStartedWorkerIds();
	return useQuery({
		...trpc.workers.list.queryOptions(),
		refetchInterval: (query) =>
			startedIds.length > 0 ||
			query.state.data?.some((worker) => worker.status === "running")
				? RUNNING_REFETCH_MS
				: IDLE_REFETCH_MS,
	});
}

export function useWorker(id: string) {
	const isStarted = useStartedWorkerIds().includes(id);
	return useQuery({
		...trpc.workers.get.queryOptions({ id }),
		refetchInterval: (query) =>
			isStarted || query.state.data?.status === "running"
				? RUNNING_REFETCH_MS
				: IDLE_REFETCH_MS,
	});
}

export function useWorkerRuns(workerId: string) {
	const isStarted = useStartedWorkerIds().includes(workerId);
	return useQuery({
		...trpc.workers.listRuns.queryOptions({ workerId }),
		refetchInterval: (query) =>
			isStarted || query.state.data?.some((run) => run.status === "running")
				? RUNNING_REFETCH_MS
				: IDLE_REFETCH_MS,
	});
}

/**
 * Manual run. The request stays open until the run finishes, so the pages show
 * progress by polling and the toast reports the outcome, not the start.
 */
export function useRunWorker(workerId: string) {
	const { t } = useTranslation("workers");
	const toast = useToast();
	const queryClient = useQueryClient();
	const isStarted = useStartedWorkerIds().includes(workerId);

	const mutation = useMutation({
		...trpc.workers.run.mutationOptions(),
		onSuccess: (run) => {
			if (run.status === "failed") {
				toast({ type: "error", body: run.error ?? t("run.failed") });
				return;
			}
			toast({ body: t("run.finished") });
		},
		onError: (error) => {
			toast({ type: "error", body: error.message || t("run.startFailed") });
		},
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: trpc.workers.pathKey() }),
	});

	return { isStarted, run: () => mutation.mutate({ workerId }) };
}
