"use client";

import type { TrackerSource } from "@brotracker/rutracker-ts/tracker/torrent-id";
import {
	skipToken,
	useIsMutating,
	useMutation,
	type UseMutationOptions,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { TRPCClientError } from "@trpc/client";
import { useTranslation } from "react-i18next";

import { plexErrorText } from "#/shared/lib/plex-error";
import { trpc } from "#/shared/lib/trpc";

import type { ConnectionCheck } from "./connection-status";
import type { TrackerDiagnosticsResult } from "./tracker-diagnostics";
import { trackerSettingsApi } from "./tracker-registry";

export type ProviderId = TrackerSource | "tmdb" | "plex";

type CheckResult = TrackerDiagnosticsResult | { ok: true };

function checkOptions(
	provider: ProviderId,
): UseMutationOptions<CheckResult, Error, void> {
	const options =
		provider === "tmdb"
			? trpc.settings.providers.tmdb.test.mutationOptions()
			: provider === "plex"
				? trpc.plex.settings.test.mutationOptions()
				: trackerSettingsApi(provider).testOptions();
	return options as UseMutationOptions<CheckResult, Error, void>;
}

/** The server has no saved settings for the provider, so there is nothing to check. */
function isNotSaved(error: Error): boolean {
	return (
		error instanceof TRPCClientError &&
		error.data?.code === "PRECONDITION_FAILED"
	);
}

/**
 * Connection check of one provider. It only runs on request; the last result is
 * shared by every settings page until the browser page is reloaded.
 */
export function useConnectionCheck(provider: ProviderId) {
	const { t } = useTranslation(["settings", "common"]);
	const queryClient = useQueryClient();
	const resultKey = ["settings", "connection-check", provider];
	const mutationKey = [...resultKey, "run"];

	const { data: check } = useQuery<ConnectionCheck | null>({
		queryKey: resultKey,
		queryFn: skipToken,
		initialData: null,
		staleTime: Number.POSITIVE_INFINITY,
		gcTime: Number.POSITIVE_INFINITY,
	});

	const save = (result: Omit<ConnectionCheck, "checkedAt"> | null) =>
		queryClient.setQueryData<ConnectionCheck | null>(
			resultKey,
			result && { ...result, checkedAt: Date.now() },
		);

	const mutation = useMutation({
		...checkOptions(provider),
		mutationKey,
		onSuccess: (result) =>
			save({
				ok: result.ok,
				error: null,
				diagnostics: "steps" in result ? result : null,
			}),
		onError: (error) =>
			save({
				ok: false,
				error: isNotSaved(error)
					? t("connection.notSaved")
					: (provider === "plex"
							? plexErrorText(error.message, t)
							: error.message) || t("testFailed", { ns: "common" }),
				diagnostics: null,
			}),
	});

	return {
		check: check ?? null,
		isChecking: useIsMutating({ mutationKey }) > 0,
		run: () => {
			save(null);
			mutation.mutate();
		},
		/** The saved settings changed, so the old result says nothing about them. */
		clear: () => save(null),
	};
}
