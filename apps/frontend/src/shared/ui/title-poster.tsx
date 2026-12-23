"use client";

import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Center } from "@astryxdesign/core/Center";
import { Icon } from "@astryxdesign/core/Icon";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Clapperboard, Tv } from "lucide-react";
import { useState } from "react";

type TitlePosterProps = {
	poster: string | null;
	kind: "films" | "tv";
	/** Empty when the name is written next to the poster. */
	alt?: string;
	/** Caption of the placeholder; leave out where there is no room for it. */
	emptyLabel?: string;
	imageClassName?: string;
};

/** 2:3 poster; a missing or broken image becomes a placeholder with the kind's icon. */
export function TitlePoster({
	poster,
	kind,
	alt = "",
	emptyLabel,
	imageClassName,
}: TitlePosterProps) {
	const [brokenPoster, setBrokenPoster] = useState<string | null>(null);

	return (
		<AspectRatio className="bg-muted" fit="cover" ratio={2 / 3}>
			{poster && poster !== brokenPoster ? (
				<img
					alt={alt}
					className={imageClassName}
					decoding="async"
					loading="lazy"
					onError={() => setBrokenPoster(poster)}
					src={poster}
				/>
			) : (
				<Center height="100%" width="100%">
					<VStack gap={2} hAlign="center">
						<Icon
							color="secondary"
							icon={kind === "films" ? Clapperboard : Tv}
							size={emptyLabel ? "lg" : "sm"}
						/>
						{emptyLabel ? (
							<Text color="secondary" type="supporting">
								{emptyLabel}
							</Text>
						) : null}
					</VStack>
				</Center>
			)}
		</AspectRatio>
	);
}
