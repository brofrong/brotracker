/** Disk space that deleting the targets together with their files gives back. */
export function freedBytes(
	targets: readonly { downloadedBytes: number }[],
): number {
	return targets.reduce((sum, target) => sum + target.downloadedBytes, 0);
}

export function hasLinkedTitle(
	targets: readonly { id: string }[],
	titleLinks: Record<string, string> | undefined,
): boolean {
	return targets.some((target) => Boolean(titleLinks?.[target.id]));
}
