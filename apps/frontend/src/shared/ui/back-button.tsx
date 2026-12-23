"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { HStack } from "@astryxdesign/core/Stack";
import { useCanGoBack, useRouter } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { useTranslation } from "react-i18next";

/**
 * Back on a phone, for pages opened from anywhere. Installed to the home
 * screen, the app has no browser button for it.
 */
export function BackButton({ className }: { className?: string }) {
	const { t } = useTranslation("nav");
	const { isMobile } = useAppShellMobile();
	const canGoBack = useCanGoBack();
	const router = useRouter();

	if (!isMobile || !canGoBack) return null;

	return (
		<HStack className={className}>
			<IconButton
				icon={<Icon icon={ChevronLeft} />}
				label={t("back")}
				onClick={() => router.history.back()}
				variant="secondary"
			/>
		</HStack>
	);
}
