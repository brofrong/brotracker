"use client";

import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { BrushCleaning } from "lucide-react";
import { useTranslation } from "react-i18next";

import { trpc } from "#/shared/lib/trpc";

/** Way to the watched things that may go, next to the free space they would add to. */
export function CleanupLink() {
	const { t } = useTranslation("cleanup");
	const navigate = useNavigate();
	const { data } = useQuery(trpc.plex.settings.get.queryOptions());
	if (!data?.isSignedIn || data.cleanup.mode === "off") return null;
	return (
		<IconButton
			icon={<Icon color="secondary" icon={BrushCleaning} size="sm" />}
			label={t("open")}
			onClick={() => void navigate({ to: "/torrents/cleanup" })}
			size="sm"
			tooltip={t("open")}
			variant="ghost"
		/>
	);
}
