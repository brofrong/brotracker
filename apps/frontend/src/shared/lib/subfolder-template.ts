/**
 * Renders a preset's subfolder template (`{title}`, `{year}`) into one folder name.
 * Without a Title the torrent's name stands in. `""` means "no subfolder".
 */
export function renderSubfolder(
	template: string,
	{ title, year }: { title: string | null; year: number | null },
	torrentName: string,
): string {
	const knownYear = title === null ? null : year;
	const source =
		knownYear === null ? template.replace(/\s*\(\{year\}\)/g, "") : template;
	const rendered = source
		.replace(/\{(title|year)\}/g, (_match, key: string) =>
			key === "title" ? (title ?? torrentName) : String(knownYear ?? ""),
		)
		.replace(/[<>:"/\\|?*\p{Cc}]/gu, "")
		.trim()
		.replace(/[.\s]+$/, "");
	return /[\p{L}\p{N}]/u.test(rendered) ? rendered : "";
}
