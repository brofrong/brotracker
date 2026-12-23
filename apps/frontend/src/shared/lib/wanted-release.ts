import type { AppRouter } from "@brotracker/backend/appRouter";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";

import type { Translate } from "#/shared/i18n/translate";

/** The release a person waits for; `null` fields follow the general rules. */
export type WantedRelease = NonNullable<
	inferRouterInputs<AppRouter>["title"]["watchlistSetWanted"]["wanted"]
>;

/** The general «Жду» rules from Settings. */
export type GeneralRules =
	inferRouterOutputs<AppRouter>["settings"]["watchlist"]["get"];

type Resolution = NonNullable<WantedRelease["minResolution"]>;

/** What the resolution selector offers; "general" leaves it to the general rules. */
export const RESOLUTION_CHOICES = [
	"general",
	"720p+",
	"1080p+",
	"4K",
	"=1080p",
	"=720p",
] as const;
export type ResolutionChoice = (typeof RESOLUTION_CHOICES)[number];

const RESOLUTION_BOUNDS: Record<
	ResolutionChoice,
	[Resolution | null, Resolution | null]
> = {
	general: [null, null],
	"720p+": ["720p", null],
	"1080p+": ["1080p", null],
	"4K": ["4K", null],
	"=1080p": ["1080p", "1080p"],
	"=720p": ["720p", "720p"],
};

export type WantedForm = {
	resolution: ResolutionChoice;
	hdr: "general" | "any" | "hdr" | "sdr";
	voice: "general" | "any" | "russian";
	minSizeGb: number | null;
	maxSizeGb: number | null;
	/** Comma-separated words or phrases. */
	includeWords: string;
	excludeWords: string;
	trackers: WantedRelease["trackers"];
};

export const EMPTY_WANTED_FORM: WantedForm = {
	resolution: "general",
	hdr: "general",
	voice: "general",
	minSizeGb: null,
	maxSizeGb: null,
	includeWords: "",
	excludeWords: "",
	trackers: [],
};

export function toWantedForm(wanted: WantedRelease | null): WantedForm {
	if (!wanted) return EMPTY_WANTED_FORM;
	return {
		resolution:
			RESOLUTION_CHOICES.find((choice) => {
				const [min, max] = RESOLUTION_BOUNDS[choice];
				return min === wanted.minResolution && max === wanted.maxResolution;
			}) ?? "general",
		hdr: wanted.hdr ?? "general",
		voice: wanted.voice ?? "general",
		minSizeGb: wanted.minSizeGb,
		maxSizeGb: wanted.maxSizeGb,
		includeWords: wanted.includeWords.join(", "),
		excludeWords: wanted.excludeWords.join(", "),
		trackers: wanted.trackers,
	};
}

function splitWords(text: string): string[] {
	const words = text
		.split(",")
		.map((word) => word.trim())
		.filter((word) => word !== "");
	return [...new Set(words)];
}

/** `null` when the form asks for nothing beyond the general rules. */
export function fromWantedForm(form: WantedForm): WantedRelease | null {
	const [minResolution, maxResolution] = RESOLUTION_BOUNDS[form.resolution];
	const wanted: WantedRelease = {
		minResolution,
		maxResolution,
		hdr: form.hdr === "general" ? null : form.hdr,
		voice: form.voice === "general" ? null : form.voice,
		minSizeGb: form.minSizeGb,
		maxSizeGb: form.maxSizeGb,
		includeWords: splitWords(form.includeWords),
		excludeWords: splitWords(form.excludeWords),
		trackers: form.trackers,
	};
	const isEmpty = Object.values(wanted).every(
		(value) => value === null || (Array.isArray(value) && value.length === 0),
	);
	return isEmpty ? null : wanted;
}

/** Sizes the wrong way round can never be met. */
export function isSizeRangeValid(
	form: Pick<WantedForm, "minSizeGb" | "maxSizeGb">,
): boolean {
	return (
		form.minSizeGb === null ||
		form.maxSizeGb === null ||
		form.minSizeGb <= form.maxSizeGb
	);
}

/** The person's rules on top of the general ones, as short labels: "4K", "HDR", "до 20 ГБ". */
export function describeRules(
	rules: GeneralRules,
	wanted: WantedRelease | null,
	t: Translate,
): string[] {
	const labels: string[] = [];
	const max = wanted?.maxResolution ?? null;
	const min =
		wanted?.minResolution ?? (max === null ? rules.minResolution : max);
	labels.push(
		max !== null && max === min
			? t("rules.exactResolution", { value: min })
			: min === "4K"
				? min
				: t("rules.minResolution", { value: min }),
	);

	const hdr = wanted?.hdr ?? (rules.hdrOnly ? "hdr" : "any");
	if (hdr === "hdr") labels.push(t("rules.hdr"));
	if (hdr === "sdr") labels.push(t("rules.sdr"));

	const isVoiceRequired = wanted?.voice
		? wanted.voice === "russian"
		: rules.requireRussianVoice;
	labels.push(isVoiceRequired ? t("rules.voice") : t("rules.anyVoice"));

	if (wanted) {
		const { minSizeGb, maxSizeGb } = wanted;
		if (minSizeGb !== null && maxSizeGb !== null) {
			labels.push(t("rules.sizeRange", { min: minSizeGb, max: maxSizeGb }));
		} else if (minSizeGb !== null) {
			labels.push(t("rules.minSize", { value: minSizeGb }));
		} else if (maxSizeGb !== null) {
			labels.push(t("rules.maxSize", { value: maxSizeGb }));
		}
		for (const word of wanted.includeWords) {
			labels.push(t("rules.include", { word }));
		}
		for (const word of wanted.excludeWords) {
			labels.push(t("rules.exclude", { word }));
		}
		for (const tracker of wanted.trackers) {
			labels.push(t(`tracker.${tracker}`));
		}
	}
	return labels;
}

/** One-tap starting points of the form: what people usually hold out for. */
export const WANTED_PRESETS = {
	uhd: { resolution: "4K", hdr: "hdr" },
	remux: { resolution: "1080p+", includeWords: "Remux" },
	compact: { resolution: "=1080p", maxSizeGb: 15 },
	original: { voice: "any" },
} as const satisfies Record<string, Partial<WantedForm>>;
export type WantedPreset = keyof typeof WANTED_PRESETS;

export function isPresetApplied(form: WantedForm, name: WantedPreset): boolean {
	const preset: Partial<WantedForm> = WANTED_PRESETS[name];
	return (Object.keys(preset) as Array<keyof WantedForm>).every(
		(key) => form[key] === preset[key],
	);
}

/** Puts a preset on, or takes back exactly the fields it had set. */
export function togglePreset(form: WantedForm, name: WantedPreset): WantedForm {
	if (!isPresetApplied(form, name)) return { ...form, ...WANTED_PRESETS[name] };
	const cleared = Object.keys(WANTED_PRESETS[name]).map((key) => [
		key,
		EMPTY_WANTED_FORM[key as keyof WantedForm],
	]);
	return { ...form, ...Object.fromEntries(cleared) };
}
