"use client";

import { Theme } from "@astryxdesign/core/theme";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useReducer,
	useSyncExternalStore,
} from "react";

import { type AccentChoice, DEFAULT_ACCENT } from "#/shared/lib/accent";
import {
	ACCENT_STORAGE_KEY,
	applyAccent,
	readStoredAccent,
	storeAccent,
} from "#/shared/lib/accent-storage";
import { glassTheme } from "#/themes/glass/glass.js";
import { GLASS_SURFACES } from "#/themes/glass/surfaces";

export type StoredThemeMode = "light" | "dark" | "auto";
export type AstryxThemeMode = "light" | "dark" | "system";

const THEME_STORAGE_KEY = "theme";

/** Page color per mode, for the browser's own bars. */
export const PAGE_COLOR = {
	light: GLASS_SURFACES.light.body,
	dark: GLASS_SURFACES.dark.body,
};

/** Both `theme-color` tags take the picked mode; "auto" gives each its own back. */
function paintBrowserBars(stored: StoredThemeMode) {
	for (const meta of document.querySelectorAll<HTMLMetaElement>(
		'meta[name="theme-color"]',
	)) {
		const own = meta.media.includes("dark") ? "dark" : "light";
		meta.content = PAGE_COLOR[stored === "auto" ? own : stored];
	}
}

function storedToAstryxMode(stored: StoredThemeMode): AstryxThemeMode {
	return stored === "auto" ? "system" : stored;
}

function readStoredMode(): StoredThemeMode {
	if (typeof window === "undefined") {
		return "auto";
	}

	const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
	if (stored === "light" || stored === "dark" || stored === "auto") {
		return stored;
	}

	return "auto";
}

/** Shared by the color mode and the accent: both live in localStorage. */
const appearanceListeners = new Set<() => void>();

function subscribeAppearance(onStoreChange: () => void) {
	appearanceListeners.add(onStoreChange);

	const onStorage = (event: StorageEvent) => {
		if (event.key === THEME_STORAGE_KEY || event.key === ACCENT_STORAGE_KEY) {
			onStoreChange();
		}
	};

	window.addEventListener("storage", onStorage);

	return () => {
		appearanceListeners.delete(onStoreChange);
		window.removeEventListener("storage", onStorage);
	};
}

function notifyAppearanceChange() {
	for (const listener of appearanceListeners) {
		listener();
	}
}

function getThemeModeSnapshot(): StoredThemeMode {
	return readStoredMode();
}

function getThemeModeServerSnapshot(): StoredThemeMode {
	return "auto";
}

type ThemeModeContextValue = {
	mode: AstryxThemeMode;
	storedMode: StoredThemeMode;
	setStoredMode: (mode: StoredThemeMode) => void;
};

function setAccent(accent: AccentChoice) {
	storeAccent(accent);
	notifyAppearanceChange();
}

/** The app's accent color: a preset name or a `#rrggbb` color. */
export function useAccent() {
	const accent = useSyncExternalStore(
		subscribeAppearance,
		readStoredAccent,
		() => DEFAULT_ACCENT,
	);
	return { accent, setAccent };
}

const ThemeModeContext = createContext<ThemeModeContextValue | null>(null);

export function useThemeMode() {
	const context = useContext(ThemeModeContext);
	if (!context) {
		throw new Error("useThemeMode must be used within ThemeProvider");
	}

	return context;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
	const storedMode = useSyncExternalStore(
		subscribeAppearance,
		getThemeModeSnapshot,
		getThemeModeServerSnapshot,
	);

	// Hydration starts from the server's "auto", and Theme then takes the stored
	// mode off <html>. Rendering again before the browser paints brings it back;
	// the store's own re-read comes after a frame in the wrong mode.
	const [, renderStoredMode] = useReducer((count: number) => count + 1, 0);
	useLayoutEffect(renderStoredMode, [renderStoredMode]);

	const setStoredMode = useCallback((mode: StoredThemeMode) => {
		window.localStorage.setItem(THEME_STORAGE_KEY, mode);
		notifyAppearanceChange();
	}, []);

	const { accent } = useAccent();
	// The <head> script has painted the stored accent already. This follows
	// changes from other tabs and refreshes a copy saved by an older version. It
	// reads storage itself: while hydrating, `accent` is still the default.
	useEffect(() => {
		applyAccent(readStoredAccent());
	}, [accent]);

	useEffect(() => paintBrowserBars(storedMode), [storedMode]);

	const mode = storedToAstryxMode(storedMode);

	return (
		<ThemeModeContext.Provider value={{ mode, storedMode, setStoredMode }}>
			<Theme theme={glassTheme} mode={mode}>
				{children}
			</Theme>
		</ThemeModeContext.Provider>
	);
}
