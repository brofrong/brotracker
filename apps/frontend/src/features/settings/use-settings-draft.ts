"use client";

import { useState } from "react";

/** Drafts are plain JSON values built by one function, so their key order matches. */
function isSameDraft(a: unknown, b: unknown): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Editable copy of saved settings. Edits belong to the saved value they were
 * made on: once the server returns something different, the form shows that.
 */
export function useSettingsDraft<TData, TDraft extends object>(
	data: TData | undefined,
	toDraft: (data: TData) => TDraft,
) {
	const [edits, setEdits] = useState<{ source: TData; draft: TDraft } | null>(
		null,
	);
	const saved = data === undefined ? null : toDraft(data);
	const draft = edits !== null && edits.source === data ? edits.draft : saved;

	return {
		draft,
		isDirty: draft !== null && !isSameDraft(draft, saved),
		update: (change: Partial<TDraft> | ((draft: TDraft) => TDraft)) => {
			if (data === undefined) {
				return;
			}
			setEdits((current) => {
				const base =
					current !== null && current.source === data
						? current.draft
						: toDraft(data);
				return {
					source: data,
					draft:
						typeof change === "function"
							? change(base)
							: { ...base, ...change },
				};
			});
		},
		reset: () => setEdits(null),
	};
}
