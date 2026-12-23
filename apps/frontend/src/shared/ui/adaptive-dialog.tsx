"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Dialog, type DialogProps } from "@astryxdesign/core/Dialog";
import type { ReactNode } from "react";

type Props = Pick<
	DialogProps,
	"isOpen" | "maxHeight" | "onKeyDown" | "purpose" | "width"
> & {
	/** Accessible name of the sheet; a Dialog takes its own from DialogHeader. */
	label: string;
	onOpenChange: (isOpen: boolean) => void;
	/**
	 * `hug` for a short question. `tall` for a list, or anything with a text
	 * field: only a tall sheet keeps the field above the keyboard.
	 */
	sheetHeight: "hug" | "tall";
	/** The same Layout with DialogHeader either way. */
	children: ReactNode;
};

/** A Dialog that rises from the bottom edge on a phone, within a thumb's reach. */
export function AdaptiveDialog({
	isOpen,
	onOpenChange,
	purpose,
	label,
	sheetHeight,
	children,
	...dialogProps
}: Props) {
	const { isMobile } = useAppShellMobile();

	if (isMobile) {
		return (
			<BottomSheet
				height={sheetHeight}
				isOpen={isOpen}
				label={label}
				onOpenChange={onOpenChange}
				purpose={purpose}
			>
				{children}
			</BottomSheet>
		);
	}

	return (
		<Dialog
			isOpen={isOpen}
			onOpenChange={onOpenChange}
			purpose={purpose}
			{...dialogProps}
		>
			{children}
		</Dialog>
	);
}
