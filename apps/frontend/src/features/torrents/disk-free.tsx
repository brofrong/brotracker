"use client";

import { Icon } from "@astryxdesign/core/Icon";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { HardDrive } from "lucide-react";
import { useTranslation } from "react-i18next";

import { formatBytes } from "#/shared/lib/format";
import { trpc } from "#/shared/lib/trpc";

const GIB = 1024 ** 3;
const DISK_FREE_WARNING_GIB = 500;
const DISK_FREE_CRITICAL_GIB = 200;

function diskFreeIconColor(freeBytes: number): "success" | "warning" | "error" {
	if (freeBytes < DISK_FREE_CRITICAL_GIB * GIB) return "error";
	if (freeBytes < DISK_FREE_WARNING_GIB * GIB) return "warning";
	return "success";
}

function diskFreeTooltip(freeBytes: number, t: TFunction<"transfers">): string {
	const amount = formatBytes(freeBytes);
	if (freeBytes < DISK_FREE_CRITICAL_GIB * GIB) {
		return t("disk.critical", { amount });
	}
	if (freeBytes < DISK_FREE_WARNING_GIB * GIB) {
		return t("disk.warning", { amount });
	}
	return t("disk.ok", { amount });
}

/** Free space of the downloads disk; the icon's color warns when it runs out. */
export function DiskFree() {
	const { t } = useTranslation("transfers");
	const { data } = useQuery({
		...trpc.engine.freeSpace.queryOptions(),
		refetchInterval: 5000,
	});
	const freeBytes = data?.freeSpaceOnDisk ?? null;

	if (freeBytes === null) {
		const label = t("disk.unknown");
		return (
			<Tooltip content={label} placement="above">
				<Icon color="tertiary" icon={HardDrive} label={label} size="sm" />
			</Tooltip>
		);
	}

	const label = diskFreeTooltip(freeBytes, t);
	return (
		<Tooltip content={label} placement="above">
			<HStack gap={1.5} vAlign="center">
				<Icon
					color={diskFreeIconColor(freeBytes)}
					icon={HardDrive}
					label={label}
					size="sm"
				/>
				<Text hasTabularNumbers type="supporting">
					{formatBytes(freeBytes)}
				</Text>
			</HStack>
		</Tooltip>
	);
}
