"use client";

import { Icon } from "@astryxdesign/core/Icon";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Star } from "lucide-react";
import type { SVGProps } from "react";

import { useLocale } from "#/shared/i18n/locale-provider";

function FilledStarIcon(props: SVGProps<SVGSVGElement>) {
	return <Star {...props} fill="currentColor" />;
}

/** "★ 8.4" */
export function TitleRating({ rating }: { rating: number }) {
	const { bcp47 } = useLocale();

	return (
		<HStack className="shrink-0" gap={1} vAlign="center">
			<Icon color="warning" icon={FilledStarIcon} size="xsm" />
			<Text color="primary" hasTabularNumbers type="supporting">
				{rating.toLocaleString(bcp47, {
					minimumFractionDigits: 1,
					maximumFractionDigits: 1,
				})}
			</Text>
		</HStack>
	);
}
