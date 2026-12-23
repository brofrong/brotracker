"use client";

import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Center } from "@astryxdesign/core/Center";
import { Icon } from "@astryxdesign/core/Icon";
import { VStack } from "@astryxdesign/core/Stack";
import { ImageOff } from "lucide-react";

/** 2:3 poster; decorative, the name is always written next to it. */
export function Poster({
	src,
	width,
}: {
	src: string | null;
	width: number | string;
}) {
	return (
		<VStack className="shrink-0" width={width}>
			<AspectRatio
				className="overflow-hidden rounded-md bg-muted"
				fit="cover"
				ratio={2 / 3}
			>
				{src ? (
					<img alt="" loading="lazy" src={src} />
				) : (
					<Center height="100%" width="100%">
						<Icon color="secondary" icon={ImageOff} size="sm" />
					</Center>
				)}
			</AspectRatio>
		</VStack>
	);
}
