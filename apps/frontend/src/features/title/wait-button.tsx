"use client";

import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { useEntryAnimation } from "@astryxdesign/core/hooks";
import { Icon } from "@astryxdesign/core/Icon";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { useTheme } from "@astryxdesign/core/theme";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Hourglass, Plus, SlidersHorizontal, X } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useLocale } from "#/shared/i18n/locale-provider";
import { formatProgress } from "#/shared/lib/format";
import { formatRelativeTime } from "#/shared/lib/relative-time";
import { trpc } from "#/shared/lib/trpc";
import {
	describeRules,
	type GeneralRules,
	type WantedRelease,
} from "#/shared/lib/wanted-release";
import { RuleTokens } from "#/shared/ui/rule-tokens";
import { WantedReleaseDialog } from "#/shared/ui/wanted-release-dialog";

import {
	canWaitForOther,
	closestRejected,
	confettiColors,
	nextAction,
	parseCssDuration,
	releaseNote,
	type TitleWatchState,
	type WaitButtonState,
	waitButtonState,
	waitingAnswer,
	type WaitItem,
	type WaitStage,
} from "./wait-state";

const CONFETTI_COLOR_TOKENS = [
	"--color-data-categorical-blue",
	"--color-data-categorical-orange",
	"--color-data-categorical-purple",
	"--color-data-categorical-green",
	"--color-data-categorical-pink",
	"--color-data-categorical-teal",
] as const;

const FALLBACK_DURATION_MS = 400;
const FALLBACK_EASING = "ease-out";
const PARTICLE_COUNT = 40;
const VIBRATE_MS = 15;
const POLL_MS = 5_000;
/** The panel reads as a note under the title, not as a page-wide block. */
const PANEL_MAX_WIDTH = 480;

const STAGE_BADGE_VARIANT: Record<WaitStage, "blue" | "purple" | "green"> = {
	downloading: "blue",
	tracking: "purple",
	completed: "green",
};

function prefersReducedMotion(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

/** Tap feedback for «Жду»: squeeze + ring, confetti burst, a short vibration. */
function celebrate(element: HTMLElement, token: (name: string) => string) {
	animateButton(element, token("--color-accent"), token("--spacing-3"));
	void burstConfetti(
		element,
		confettiColors(token, CONFETTI_COLOR_TOKENS),
	).catch(() => undefined);
	if (!prefersReducedMotion()) {
		navigator.vibrate?.(VIBRATE_MS);
	}
}

/** Squeeze-and-spring plus an expanding accent ring, timed by the theme's motion tokens. */
function animateButton(element: HTMLElement, accent: string, ring: string) {
	if (prefersReducedMotion() || typeof element.animate !== "function") {
		return;
	}
	const computed = getComputedStyle(element);
	const duration = parseCssDuration(
		computed.getPropertyValue("--duration-medium"),
		FALLBACK_DURATION_MS,
	);
	const easing =
		computed.getPropertyValue("--ease-standard").trim() || FALLBACK_EASING;
	const ringFrom = `0 0 0 0 color-mix(in srgb, ${accent} 55%, transparent)`;
	const ringTo = `0 0 0 ${ring} color-mix(in srgb, ${accent} 0%, transparent)`;

	element.animate(
		[
			{ transform: "scale(1)", boxShadow: ringFrom },
			{ transform: "scale(0.92)", offset: 0.25 },
			{ transform: "scale(1.06)", offset: 0.6 },
			{ transform: "scale(1)", boxShadow: ringTo },
		],
		{ duration, easing },
	);
}

async function burstConfetti(element: HTMLElement, colors: string[]) {
	if (typeof window === "undefined") {
		return;
	}
	const { default: confetti } = await import("canvas-confetti");
	const rect = element.getBoundingClientRect();
	await confetti({
		particleCount: PARTICLE_COUNT,
		spread: 70,
		startVelocity: 25,
		scalar: 0.7,
		ticks: 120,
		origin: {
			x: (rect.left + rect.width / 2) / window.innerWidth,
			y: (rect.top + rect.height / 2) / window.innerHeight,
		},
		colors: colors.length > 0 ? colors : undefined,
		disableForReducedMotion: true,
	});
}

/** What an added Title is going to be waited for, before the first tap. */
function WaitHint({ rules }: { rules: GeneralRules }) {
	const { t } = useTranslation("title");
	const { t: tWatchlist } = useTranslation("watchlist");
	return (
		<Text type="supporting">
			{t("wait.hint", {
				hours: rules.checkIntervalHours,
				rules: describeRules(rules, null, tWatchlist).join(" · "),
			})}
		</Text>
	);
}

/** The release being waited for, what the trackers said last and when they are asked again. */
function WaitingPanel({
	item,
	rules,
	isSearching,
	onEdit,
}: {
	item: WaitItem;
	rules: GeneralRules;
	isSearching: boolean;
	onEdit: () => void;
}) {
	const { t } = useTranslation("title");
	const { t: tWatchlist } = useTranslation("watchlist");
	const { bcp47 } = useLocale();
	const { isMobile } = useAppShellMobile();
	const entryStyle = useEntryAnimation("fadeIn");
	const now = new Date();
	const answer = isSearching
		? { text: t("wait.searching"), variant: "accent" as const }
		: waitingAnswer(item, tWatchlist);
	const closest = closestRejected(item.findings);
	const release = releaseNote(item.schedule, tWatchlist, now, bcp47);
	const nextCheck = item.nextCheckAt
		? t("wait.nextCheck", {
				time: formatRelativeTime(item.nextCheckAt, now, bcp47),
			})
		: null;
	const timing = [release, nextCheck].filter((part) => part !== null);

	return (
		<Card
			maxWidth={PANEL_MAX_WIDTH}
			padding={3}
			width="100%"
			xstyle={entryStyle ?? undefined}
		>
			<VStack gap={2} width="100%">
				<HStack gap={2} hAlign="between" vAlign="center" wrap="nowrap">
					<HStack gap={2} vAlign="center" wrap="nowrap">
						<Icon color="accent" icon={Hourglass} size="sm" />
						<Text type="label">
							{item.wanted ? t("wait.waitingOwn") : t("wait.waitingGeneral")}
						</Text>
					</HStack>
					<Button
						// On a phone the icon would cut the label short.
						icon={
							isMobile ? undefined : <Icon icon={SlidersHorizontal} size="sm" />
						}
						label={t("wait.edit")}
						onClick={onEdit}
						size="sm"
						variant="ghost"
					/>
				</HStack>
				<RuleTokens labels={describeRules(rules, item.wanted, tWatchlist)} />
				<HStack gap={2} vAlign="center" width="100%" wrap="nowrap">
					<StackItem className="shrink-0">
						<StatusDot
							isPulsing={isSearching}
							label={answer.text}
							variant={answer.variant}
						/>
					</StackItem>
					<StackItem className="min-w-0" size="fill">
						<Text type="supporting">{answer.text}</Text>
					</StackItem>
				</HStack>
				{closest ? (
					<Text maxLines={2} type="supporting" wordBreak="break-word">
						{t("wait.closest", {
							title: closest.title,
							reasons: closest.reasons
								.map((reason) => tWatchlist(`reason.${reason}`))
								.join(", "),
						})}
					</Text>
				) : null}
				{timing.length > 0 ? (
					<Text type="supporting">{timing.join(" · ")}</Text>
				) : null}
			</VStack>
		</Card>
	);
}

/** A found Title: the stage, the release and how far it got. */
function StagePanel({
	stage,
	item,
	onChooseOther,
}: {
	stage: WaitStage;
	item: WaitItem | null;
	onChooseOther: () => void;
}) {
	const { t } = useTranslation("title");
	const { t: tWatchlist } = useTranslation("watchlist");
	const transfer = item?.transfer ?? null;
	return (
		<VStack gap={2} hAlign="start" maxWidth={PANEL_MAX_WIDTH} width="100%">
			<HStack gap={2} vAlign="center" wrap="wrap">
				<Badge
					label={tWatchlist(`stage.${stage}`)}
					variant={STAGE_BADGE_VARIANT[stage]}
				/>
				{item?.episodes ? (
					<Text hasTabularNumbers type="supporting">
						{tWatchlist("tracking.episodes", item.episodes)}
					</Text>
				) : null}
			</HStack>
			{stage === "downloading" && transfer ? (
				<ProgressBar
					formatValueLabel={() => formatProgress(transfer.progress)}
					hasValueLabel
					isLabelHidden
					label={tWatchlist("progressAria", { name: item?.name ?? "" })}
					max={100}
					value={Math.round(transfer.progress * 100)}
				/>
			) : null}
			{item?.releaseTitle ? (
				<Text maxLines={2} type="supporting" wordBreak="break-word">
					{item.releaseTitle}
				</Text>
			) : null}
			{canWaitForOther(item) ? (
				<Button
					icon={<Icon icon={Hourglass} size="sm" />}
					label={t("wait.other")}
					onClick={onChooseOther}
					size="sm"
					variant="secondary"
				/>
			) : null}
		</VStack>
	);
}

export function WaitButton({
	titleId,
	watch,
	isFullWidth,
	isPrimary,
}: {
	titleId: string;
	watch: { id: string; watch: TitleWatchState } | null;
	isFullWidth: boolean;
	/** Whether waiting is the main thing to do with this Title. */
	isPrimary: boolean;
}) {
	const { t } = useTranslation("title");
	const { t: tWatchlist } = useTranslation("watchlist");
	const { token } = useTheme();
	const toast = useToast();
	const queryClient = useQueryClient();
	const buttonRef = useRef<HTMLButtonElement>(null);
	// Synchronous guard: two taps in one frame must not create two watch rows.
	const inFlightRef = useRef(false);
	// Optimistic state while a request is in flight; cleared once title.get refetched.
	const [optimistic, setOptimistic] = useState<"add" | "waiting" | null>(null);
	const [isChoosing, setIsChoosing] = useState(false);

	const detailsQuery = useQuery({
		...trpc.title.waitDetails.queryOptions({ titleId }),
		refetchInterval: (query) => {
			const progress = query.state.data?.item?.transfer?.progress;
			return progress !== undefined && progress < 1 ? POLL_MS : false;
		},
	});
	const rules = detailsQuery.data?.rules ?? null;
	const item = detailsQuery.data?.item ?? null;
	// The page this button stands on has loaded the Title already.
	const name =
		queryClient.getQueryData(trpc.title.get.queryKey({ id: titleId }))?.meta
			.name ??
		item?.name ??
		"";

	const refreshTitle = () =>
		Promise.all([
			queryClient.invalidateQueries({
				queryKey: trpc.title.get.queryKey({ id: titleId }),
			}),
			...[
				trpc.title.waitDetails,
				trpc.title.watchlist,
				trpc.title.watchlistOverview,
				trpc.title.watchlistHistory,
			].map((procedure) =>
				queryClient.invalidateQueries({ queryKey: procedure.pathKey() }),
			),
		]);

	// The first search starts right away instead of at the next scheduled one.
	// Its failure is not the person's: the row keeps the reason and is retried.
	const checkMutation = useMutation({
		...trpc.title.watchlistCheck.mutationOptions(),
		onSettled: refreshTitle,
	});

	const waitMutation = useMutation({
		...trpc.title.wait.mutationOptions(),
		onSuccess: async (view) => {
			if (view.watch === "waiting") {
				checkMutation.mutate({ id: view.id });
			}
			await refreshTitle();
		},
		onError: (error) => {
			toast({ type: "error", body: error.message });
		},
		onSettled: () => {
			inFlightRef.current = false;
			setOptimistic(null);
		},
	});

	const removeMutation = useMutation({
		...trpc.title.watchlistRemove.mutationOptions(),
		onSuccess: async () => {
			waitMutation.reset();
			await refreshTitle();
		},
		onError: (error) => {
			toast({ type: "error", body: error.message });
		},
		onSettled: () => {
			inFlightRef.current = false;
			setOptimistic(null);
		},
	});

	// The wait result bridges the gap if title.get has not caught up yet.
	const current =
		watch && watch.watch !== "off" ? watch : (waitMutation.data ?? watch);
	const state: WaitButtonState = optimistic
		? { kind: optimistic }
		: waitButtonState(current);
	const isBusy = waitMutation.isPending || removeMutation.isPending;
	const width = isFullWidth ? "100%" : undefined;

	const startWaiting = (wanted?: WantedRelease | null) => {
		inFlightRef.current = true;
		waitMutation.mutate(
			{ id: titleId, wanted },
			{ onSuccess: () => setIsChoosing(false) },
		);
	};

	const releaseDialog = rules ? (
		<WantedReleaseDialog
			isAgain={state.kind === "stage"}
			isOpen={isChoosing}
			isPending={waitMutation.isPending}
			name={name}
			onOpenChange={setIsChoosing}
			onSubmit={(wanted) => {
				if (!inFlightRef.current) startWaiting(wanted);
			}}
			rules={rules}
			submitLabel={tWatchlist(
				state.kind === "waiting" ? "wanted.save" : "wanted.wait",
			)}
			wanted={item?.wanted ?? null}
		/>
	) : null;

	if (state.kind === "stage") {
		return (
			<>
				<StagePanel
					item={item}
					onChooseOther={() => setIsChoosing(true)}
					stage={state.stage}
				/>
				{releaseDialog}
			</>
		);
	}

	const isWaiting = state.kind === "waiting";
	const onClick = () => {
		if (isBusy || inFlightRef.current) {
			return;
		}
		const action = nextAction(state);
		if (action === "wait") {
			setOptimistic("waiting");
			const element = buttonRef.current;
			if (element) {
				celebrate(element, token);
			}
			startWaiting();
		} else if (action === "remove" && current) {
			inFlightRef.current = true;
			setOptimistic("add");
			removeMutation.mutate({ id: current.id });
		}
	};

	return (
		<VStack gap={2} hAlign={isFullWidth ? "stretch" : "start"} width="100%">
			{isWaiting && rules && item?.watch === "waiting" ? (
				<WaitingPanel
					isSearching={checkMutation.isPending}
					item={item}
					onEdit={() => setIsChoosing(true)}
					rules={rules}
				/>
			) : null}
			<HStack gap={2} width={width} wrap="wrap">
				{/* One element for both states: the tap animation runs on it. */}
				<Button
					aria-busy={isBusy}
					aria-disabled={isBusy}
					icon={<Icon icon={isWaiting ? X : Plus} size="sm" />}
					label={isWaiting ? t("wait.stop") : t("wait.add")}
					onClick={onClick}
					ref={buttonRef}
					variant={isWaiting || !isPrimary ? "secondary" : "primary"}
					width={width}
				/>
				{!isWaiting && rules ? (
					<Button
						icon={<Icon icon={SlidersHorizontal} size="sm" />}
						isDisabled={isBusy}
						label={t("wait.choose")}
						onClick={() => setIsChoosing(true)}
						variant="secondary"
						width={width}
					/>
				) : null}
			</HStack>
			{!isWaiting && rules ? <WaitHint rules={rules} /> : null}
			{releaseDialog}
		</VStack>
	);
}
