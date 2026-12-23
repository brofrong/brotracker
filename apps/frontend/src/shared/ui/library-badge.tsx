"use client";

import { Badge } from "@astryxdesign/core/Badge";
import { Icon } from "@astryxdesign/core/Icon";
import { Check, Download } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { LibraryStatus } from "#/shared/lib/title-library";

/** Marks a Title that is already in the downloads. */
export function LibraryBadge({
	status,
	label,
}: {
	status: LibraryStatus;
	/** Replaces the default "Downloaded" / "Downloading". */
	label?: string;
}) {
	const { t } = useTranslation("title");
	return (
		<Badge
			icon={
				<Icon icon={status === "downloaded" ? Check : Download} size="xsm" />
			}
			label={label ?? t(`library.${status}`)}
			variant={status === "downloaded" ? "success" : "info"}
		/>
	);
}

/** Compact form of the badge for dense cards. */
export function LibraryIcon({ status }: { status: LibraryStatus }) {
	const { t } = useTranslation("title");
	return (
		<Icon
			color={status === "downloaded" ? "success" : "info"}
			icon={status === "downloaded" ? Check : Download}
			label={t(`library.${status}`)}
			size="sm"
		/>
	);
}
