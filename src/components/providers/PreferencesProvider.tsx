"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { MotionConfig } from "motion/react";
import {
  DEFAULT_USER_PREFERENCES,
  PREFERENCE_STORAGE_KEYS,
  type AppLanguage,
  type ThemeMode,
  type ThemePalette,
  type UserPreferences,
} from "@/lib/preferences/types";
import {
  formatCurrencyLocale,
  formatDateLocale,
  formatNumberLocale,
  translate,
  type TranslationKey,
} from "@/lib/i18n";

export type PreferenceSaveStatus = "idle" | "saving" | "saved" | "error";

interface PreferencesContextValue {
  palette: ThemePalette;
  themeMode: ThemeMode;
  resolvedTheme: "light" | "dark";
  language: AppLanguage;
  saveStatus: PreferenceSaveStatus;
  saveError: string | null;
  setPalette: (palette: ThemePalette) => Promise<void>;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  setLanguage: (language: AppLanguage) => Promise<void>;
  t: (key: TranslationKey | string) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatCurrency: (value: number, currency?: string) => string;
  formatDate: (input: Date | string, options?: Intl.DateTimeFormatOptions) => string;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function applyDomPreferences(prefs: UserPreferences): "light" | "dark" {
  if (typeof document === "undefined") return "light";
  const root = document.documentElement;
  root.setAttribute("data-palette", prefs.palette);
  root.setAttribute("lang", prefs.language);

  const systemDark =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const isDark =
    prefs.theme_mode === "dark" || (prefs.theme_mode === "system" && systemDark);
  root.classList.toggle("dark", isDark);

  try {
    localStorage.setItem(PREFERENCE_STORAGE_KEYS.palette, prefs.palette);
    localStorage.setItem(PREFERENCE_STORAGE_KEYS.themeMode, prefs.theme_mode);
    localStorage.setItem(PREFERENCE_STORAGE_KEYS.language, prefs.language);
  } catch {
    // ignore storage errors
  }

  return isDark ? "dark" : "light";
}

export function PreferencesProvider({
  initialPreferences,
  children,
}: {
  initialPreferences?: UserPreferences;
  children: React.ReactNode;
}) {
  const [prefs, setPrefs] = useState<UserPreferences>(
    initialPreferences ?? DEFAULT_USER_PREFERENCES
  );
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">("light");
  const [saveStatus, setSaveStatus] = useState<PreferenceSaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const latestRequestRef = useRef(0);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync initial DOM attributes and listen for OS theme changes when mode === 'system'
  useEffect(() => {
    setResolvedTheme(applyDomPreferences(prefs));

    if (typeof window === "undefined") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (prefs.theme_mode === "system") {
        setResolvedTheme(applyDomPreferences(prefs));
      }
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [prefs]);

  const updatePreference = useCallback(
    async (patch: Partial<UserPreferences>) => {
      const previous = prefs;
      const next: UserPreferences = { ...prefs, ...patch };
      setPrefs(next);
      setResolvedTheme(applyDomPreferences(next));
      setSaveStatus("saving");
      setSaveError(null);

      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
      }

      const requestId = ++latestRequestRef.current;

      try {
        const res = await fetch("/api/preferences", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (!res.ok) {
          const payload = await res.json().catch(() => null);
          throw new Error(payload?.error || "Failed to save preferences");
        }
        if (requestId === latestRequestRef.current) {
          setSaveStatus("saved");
          savedTimerRef.current = setTimeout(() => {
            setSaveStatus("idle");
          }, 2200);
        }
      } catch (err) {
        if (requestId === latestRequestRef.current) {
          setPrefs(previous);
          setResolvedTheme(applyDomPreferences(previous));
          setSaveStatus("error");
          setSaveError(
            err instanceof Error ? err.message : "Failed to save preferences"
          );
        }
      }
    },
    [prefs]
  );

  const setPalette = useCallback(
    (palette: ThemePalette) => updatePreference({ palette }),
    [updatePreference]
  );
  const setThemeMode = useCallback(
    (theme_mode: ThemeMode) => updatePreference({ theme_mode }),
    [updatePreference]
  );
  const setLanguage = useCallback(
    (language: AppLanguage) => updatePreference({ language }),
    [updatePreference]
  );

  const t = useCallback(
    (key: TranslationKey | string) => translate(prefs.language, key),
    [prefs.language]
  );

  const formatNumber = useCallback(
    (value: number, options?: Intl.NumberFormatOptions) =>
      formatNumberLocale(value, prefs.language, options),
    [prefs.language]
  );

  const formatCurrency = useCallback(
    (value: number, currency?: string) =>
      formatCurrencyLocale(value, prefs.language, currency),
    [prefs.language]
  );

  const formatDate = useCallback(
    (input: Date | string, options?: Intl.DateTimeFormatOptions) =>
      formatDateLocale(input, prefs.language, options),
    [prefs.language]
  );

  const value = useMemo<PreferencesContextValue>(
    () => ({
      palette: prefs.palette,
      themeMode: prefs.theme_mode,
      resolvedTheme,
      language: prefs.language,
      saveStatus,
      saveError,
      setPalette,
      setThemeMode,
      setLanguage,
      t,
      formatNumber,
      formatCurrency,
      formatDate,
    }),
    [
      prefs.palette,
      prefs.theme_mode,
      prefs.language,
      resolvedTheme,
      saveStatus,
      saveError,
      setPalette,
      setThemeMode,
      setLanguage,
      t,
      formatNumber,
      formatCurrency,
      formatDate,
    ]
  );

  return (
    <PreferencesContext.Provider value={value}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </PreferencesContext.Provider>
  );
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    return {
      palette: DEFAULT_USER_PREFERENCES.palette,
      themeMode: DEFAULT_USER_PREFERENCES.theme_mode,
      resolvedTheme: "light",
      language: DEFAULT_USER_PREFERENCES.language,
      saveStatus: "idle",
      saveError: null,
      setPalette: async () => {},
      setThemeMode: async () => {},
      setLanguage: async () => {},
      t: (key) => translate("id", key),
      formatNumber: (value, options) => formatNumberLocale(value, "id", options),
      formatCurrency: (value, currency) => formatCurrencyLocale(value, "id", currency),
      formatDate: (input, options) => formatDateLocale(input, "id", options),
    };
  }
  return ctx;
}
