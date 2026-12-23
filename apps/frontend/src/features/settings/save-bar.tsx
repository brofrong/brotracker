"use client";

import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { LayoutFooter } from "@astryxdesign/core/Layout";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { useBlocker } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { saveErrorText } from "./save-error";

type SaveState = {
	isPending: boolean;
	isSuccess: boolean;
	error: { message: string } | null;
	/** Forgets the result of the last save. */
	reset: () => void;
};

/** Asks before leaving the section, or closing the page, with unsaved changes. */
function LeaveGuard({ isDirty }: { isDirty: boolean }) {
	const { t } = useTranslation("settings");
	const blocker = useBlocker({
		shouldBlockFn: ({ current, next }) => current.pathname !== next.pathname,
		disabled: !isDirty,
		enableBeforeUnload: isDirty,
		withResolver: true,
	});

	return (
		<AlertDialog
			isOpen={blocker.status === "blocked"}
			onOpenChange={(isOpen) => {
				if (!isOpen) {
					blocker.reset?.();
				}
			}}
			title={t("leave.title")}
			description={t("leave.description")}
			cancelLabel={t("leave.stay")}
			actionLabel={t("leave.confirm")}
			onAction={() => blocker.proceed?.()}
		/>
	);
}

/**
 * Pinned bar of a settings form: whether everything is saved, and the actions.
 * Submits the surrounding form unless `onSave` is given.
 */
export function SaveBar({
	isDirty,
	canSave,
	isBusy = false,
	blockedReason,
	save,
	onSave,
	onDiscard,
}: {
	isDirty: boolean;
	canSave: boolean;
	isBusy?: boolean;
	/** Why the changes cannot be saved yet. */
	blockedReason?: string;
	save: SaveState;
	onSave?: () => void;
	onDiscard: () => void;
}) {
	const { t } = useTranslation(["settings", "common"]);
	const { isMobile } = useAppShellMobile();

	// A phone has no height to spare for a bar with nothing to do or say.
	if (
		isMobile &&
		!isDirty &&
		!save.isPending &&
		!save.isSuccess &&
		!save.error
	) {
		return null;
	}

	const state = save.isPending
		? ({ variant: "accent", label: t("form.saving") } as const)
		: isDirty
			? ({
					variant: "warning",
					label: !canSave && blockedReason ? blockedReason : t("form.dirty"),
				} as const)
			: save.isSuccess
				? ({ variant: "success", label: t("saved", { ns: "common" }) } as const)
				: ({ variant: "neutral", label: t("form.clean") } as const);

	return (
		<LayoutFooter hasDivider padding={4}>
			<LeaveGuard isDirty={isDirty} />
			<VStack gap={3} width="100%">
				{save.error ? (
					<Banner
						status="error"
						title={t("saveFailed", { ns: "common" })}
						description={saveErrorText(save.error.message)}
					/>
				) : null}
				<HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
					<HStack gap={2} role="status" vAlign="center">
						<StatusDot
							aria-hidden
							label={state.label}
							variant={state.variant}
							isPulsing={save.isPending}
						/>
						<Text type="label">{state.label}</Text>
					</HStack>
					<HStack className="ms-auto" gap={2} vAlign="center">
						{isDirty ? (
							<Button
								isDisabled={save.isPending}
								label={t("form.discard")}
								onClick={() => {
									save.reset();
									onDiscard();
								}}
								type="button"
								variant="ghost"
							/>
						) : null}
						<Button
							isDisabled={!canSave || isBusy || save.isPending}
							isLoading={save.isPending}
							label={t("save", { ns: "common" })}
							onClick={onSave}
							type={onSave ? "button" : "submit"}
							variant={isDirty ? "primary" : "secondary"}
						/>
					</HStack>
				</HStack>
			</VStack>
		</LayoutFooter>
	);
}
