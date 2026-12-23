/**
 * Text of a failed save. Rejected input arrives as a JSON list of validation
 * issues; only their messages are meant for people.
 */
export function saveErrorText(message: string): string | undefined {
	if (!message.trimStart().startsWith("[")) {
		return message || undefined;
	}
	try {
		const issues = JSON.parse(message) as { message?: unknown }[];
		const texts = issues
			.map((issue) => issue?.message)
			.filter((text): text is string => typeof text === "string");
		return [...new Set(texts)].join(". ") || message;
	} catch {
		return message;
	}
}
