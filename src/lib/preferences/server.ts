import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  DEFAULT_USER_PREFERENCES,
  type AppLanguage,
  type ThemeMode,
  type ThemePalette,
  type UserPreferences,
} from "./types";

const VALID_PALETTES = new Set<ThemePalette>(["mono", "pastel", "ocean", "sage"]);
const VALID_MODES = new Set<ThemeMode>(["light", "dark", "system"]);
const VALID_LANGUAGES = new Set<AppLanguage>(["id", "en"]);

export const getUserPreferencesServer = cache(
  async (profileId: string): Promise<UserPreferences> => {
    try {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("user_preferences")
        .select("palette, theme_mode, language")
        .eq("profile_id", profileId)
        .maybeSingle();

      if (error || !data) {
        return DEFAULT_USER_PREFERENCES;
      }

      const palette = VALID_PALETTES.has(data.palette as ThemePalette)
        ? (data.palette as ThemePalette)
        : DEFAULT_USER_PREFERENCES.palette;
      const themeMode = VALID_MODES.has(data.theme_mode as ThemeMode)
        ? (data.theme_mode as ThemeMode)
        : DEFAULT_USER_PREFERENCES.theme_mode;
      const language = VALID_LANGUAGES.has(data.language as AppLanguage)
        ? (data.language as AppLanguage)
        : DEFAULT_USER_PREFERENCES.language;

      return { palette, theme_mode: themeMode, language };
    } catch {
      return DEFAULT_USER_PREFERENCES;
    }
  }
);
