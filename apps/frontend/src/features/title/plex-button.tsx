"use client";

import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { useQuery } from "@tanstack/react-query";
import { Play } from "lucide-react";
import { useTranslation } from "react-i18next";

import { trpc } from "#/shared/lib/trpc";

/** Opens the Title in Plex; nothing at all when it is not there. */
export function PlexButton({
	titleId,
	isFullWidth,
}: {
	titleId: string;
	isFullWidth: boolean;
}) {
	const { t } = useTranslation("title");
	const { data } = useQuery(trpc.plex.titleUrl.queryOptions({ titleId }));
	if (!data?.url) return null;
	return (
		<Button
			href={data.url}
			icon={<Icon color="inherit" icon={Play} size="sm" />}
			label={t("detail.watchInPlex")}
			rel="noopener noreferrer"
			target="_blank"
			variant="primary"
			width={isFullWidth ? "100%" : undefined}
		/>
	);
}
