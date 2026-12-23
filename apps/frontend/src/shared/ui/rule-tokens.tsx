"use client";

import { HStack } from "@astryxdesign/core/Stack";
import { Token } from "@astryxdesign/core/Token";

/** Release rules as a line of short tokens (`describeRules`). */
export function RuleTokens({ labels }: { labels: string[] }) {
	return (
		<HStack gap={1} wrap="wrap">
			{labels.map((label) => (
				<Token key={label} label={label} size="sm" />
			))}
		</HStack>
	);
}
