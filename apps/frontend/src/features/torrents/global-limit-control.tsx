"use client";

import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Popover } from "@astryxdesign/core/Popover";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Gauge } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { formatSpeed } from "#/shared/lib/format";
import { trpc } from "#/shared/lib/trpc";

/** The engine's limits are bytes/s; this control edits them as MB/s (empty = unlimited). */
const BYTES_PER_MB = 1024 * 1024;

function bpsToMb(bps: number | null): number | null {
	return bps == null ? null : bps / BYTES_PER_MB;
}

function mbToBps(mb: number | null): number | null {
	return mb == null ? null : Math.round(mb * BYTES_PER_MB);
}

/**
 * Header control for the Torrents page: shows the live total download/upload
 * speed, and opens a popover to set the engine's global speed limits.
 */
export function GlobalLimitControl({
	downloadSpeed,
	uploadSpeed,
}: {
	downloadSpeed: number;
	uploadSpeed: number;
}) {
	const { t } = useTranslation("transfers");
	const toast = useToast();
	const queryClient = useQueryClient();
	const [isOpen, setIsOpen] = useState(false);
	const [downloadMb, setDownloadMb] = useState<number | null>(null);
	const [uploadMb, setUploadMb] = useState<number | null>(null);

	const limitsQuery = useQuery({
		...trpc.engine.limits.get.queryOptions(),
		enabled: isOpen,
	});

	useEffect(() => {
		if (!limitsQuery.data) {
			return;
		}
		setDownloadMb(bpsToMb(limitsQuery.data.downloadBps));
		setUploadMb(bpsToMb(limitsQuery.data.uploadBps));
	}, [limitsQuery.data]);

	const setLimitsMutation = useMutation({
		...trpc.engine.limits.set.mutationOptions(),
		onSuccess: async () => {
			await queryClient.invalidateQueries({
				queryKey: trpc.engine.limits.get.queryKey(),
			});
			toast({ body: t("limits.saved") });
			setIsOpen(false);
		},
		onError: (error) => {
			toast({
				type: "error",
				body: error.message || t("limits.saveFailed"),
			});
		},
	});

	const handleSave = () => {
		setLimitsMutation.mutate({
			downloadBps: mbToBps(downloadMb),
			uploadBps: mbToBps(uploadMb),
		});
	};

	return (
		<Popover
			content={
				<VStack gap={3} width={260}>
					<Text type="label">{t("limits.title")}</Text>
					<NumberInput
						hasClear
						label={t("limits.download")}
						min={0}
						onChange={setDownloadMb}
						placeholder={t("limits.unlimited")}
						units={t("limits.unit")}
						value={downloadMb}
						width="100%"
					/>
					<NumberInput
						hasClear
						label={t("limits.upload")}
						min={0}
						onChange={setUploadMb}
						placeholder={t("limits.unlimited")}
						units={t("limits.unit")}
						value={uploadMb}
						width="100%"
					/>
					<Button
						isDisabled={limitsQuery.isLoading}
						isLoading={setLimitsMutation.isPending}
						label={t("limits.save")}
						onClick={handleSave}
						variant="primary"
						width="100%"
					/>
				</VStack>
			}
			label={t("limits.title")}
			isOpen={isOpen}
			onOpenChange={setIsOpen}
		>
			<Button
				icon={<Icon icon={Gauge} size="sm" />}
				label={`↓ ${formatSpeed(downloadSpeed)} ↑ ${formatSpeed(uploadSpeed)}`}
				size="sm"
				variant="ghost"
			/>
		</Popover>
	);
}
