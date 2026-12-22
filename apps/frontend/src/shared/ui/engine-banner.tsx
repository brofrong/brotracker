"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Section } from "@astryxdesign/core/Section";
import { Text } from "@astryxdesign/core/Text";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import {
	type EngineStatusUpdate,
	subscribeToEngineStatus,
} from "#/shared/lib/trpc-subscription";

/**
 * Warns when the built-in torrent engine is not ready (starting up or down
 * after a crash); hides itself once the supervisor reports "ready". Shown on
 * the Torrents page and on Home, next to whatever those pages already render.
 *
 * Lives in shared/ui (not features/torrents) because both the torrents and
 * home features render it; per docs/adr/0002, features must not import each
 * other, so anything shared gets promoted here.
 */
export function EngineBanner() {
	const { t } = useTranslation("common");
	const [status, setStatus] = useState<EngineStatusUpdate | null>(null);

	useEffect(() => {
		const subscription = subscribeToEngineStatus({
			onData: setStatus,
			onError: () => {
				// Stream dropped; keep showing the last known status rather than
				// flashing the banner away.
			},
		});
		return () => subscription.unsubscribe();
	}, []);

	if (!status || status.state === "ready") {
		return null;
	}

	return (
		<Section padding={4} paddingBlock={0} variant="transparent">
			<Banner
				collapsible={false}
				container="section"
				description={t("engine.unavailableDescription")}
				status="warning"
				title={t("engine.unavailableTitle")}
			>
				{status.error ? <Text type="supporting">{status.error}</Text> : null}
			</Banner>
		</Section>
	);
}
