import { type RefObject, useEffect } from "react";

/** About two screens of cards: the next ones are there before they are seen. */
const LOAD_AHEAD_PX = 1600;

function scrollParent(node: Element): Element | null {
	for (let parent = node.parentElement; parent; parent = parent.parentElement) {
		if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) {
			return parent;
		}
	}
	return null;
}

/**
 * Calls `onLoad` when the end of a list comes near. The margin has to be on the
 * element that scrolls: the page itself does not, so a viewport margin would
 * only fire once the end is already on screen.
 */
export function useLoadMore(
	endRef: RefObject<Element | null>,
	isEnabled: boolean,
	onLoad: () => void,
): void {
	useEffect(() => {
		const node = endRef.current;
		if (!node || !isEnabled) {
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					onLoad();
				}
			},
			{ root: scrollParent(node), rootMargin: `${LOAD_AHEAD_PX}px 0px` },
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, [endRef, isEnabled, onLoad]);
}
