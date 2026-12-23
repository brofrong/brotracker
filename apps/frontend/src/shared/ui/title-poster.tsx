"use client";

import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Center } from "@astryxdesign/core/Center";
import { Icon } from "@astryxdesign/core/Icon";
import { Clapperboard, Tv } from "lucide-react";
import { useState } from "react";

type TitlePosterProps = {
	poster: string | null;
	kind: "films" | "tv";
	/** Empty when the name is written next to the poster. */
	alt?: string;
};

/** 2:3 poster; a missing or broken image becomes a placeholder with the kind's icon. */
export function TitlePoster({ poster, kind, alt = "" }: TitlePosterProps) {
	const [brokenPoster, setBrokenPoster] = useState<string | null>(null);

	return (
		<AspectRatio className="bg-muted" fit="cover" ratio={2 / 3}>
			{poster && poster !== brokenPoster ? (
				<img
					alt={alt}
					decoding="async"
					loading="lazy"
					onError={() => setBrokenPoster(poster)}
					src={poster}
				/>
			) : (
				<Center height="100%" width="100%">
					<Icon
						color="secondary"
						icon={kind === "films" ? Clapperboard : Tv}
						size="sm"
					/>
				</Center>
			)}
		</AspectRatio>
	);
}
