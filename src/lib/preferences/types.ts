export type ThemePalette = "mono" | "pastel" | "ocean" | "sage";
export type ThemeMode = "light" | "dark" | "system";
export type AppLanguage = "id" | "en";

export interface UserPreferences {
  palette: ThemePalette;
  theme_mode: ThemeMode;
  language: AppLanguage;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  palette: "pastel",
  theme_mode: "system",
  language: "id",
};

export interface PaletteDefinition {
  id: ThemePalette;
  name: string;
  descriptionId: string;
  descriptionEn: string;
  swatches: [string, string, string, string];
}

export const PALETTE_DEFINITIONS: PaletteDefinition[] = [
  {
    id: "mono",
    name: "Mono",
    descriptionId: "Monokrom tegas, minimal, dan kontras tinggi.",
    descriptionEn: "Crisp monochrome, minimal, and high contrast.",
    swatches: ["#121212", "#FFFFFF", "#E2E2DE", "#A6A6A1"],
  },
  {
    id: "pastel",
    name: "Pastel",
    descriptionId: "Lembut, cerah, ramah, dengan permukaan pastel.",
    descriptionEn: "Soft, bright, approachable pastel surfaces.",
    swatches: ["#A9D2F1", "#A7E1CA", "#F1E08F", "#F6B4A3"],
  },
  {
    id: "ocean",
    name: "Ocean",
    descriptionId: "Nuansa biru laut, teal, dan navy yang analitis.",
    descriptionEn: "Deep navy, teal, and aqua analytical tones.",
    swatches: ["#173F5F", "#9FCBEF", "#9FDCE0", "#8FC6D6"],
  },
  {
    id: "sage",
    name: "Sage",
    descriptionId: "Hijau hutan alami, sage, dan pasir hangat.",
    descriptionEn: "Earthy forest green, sage, and warm sand.",
    swatches: ["#234A3A", "#BFE0C4", "#ECE2A8", "#E9C9A7"],
  },
];

export const PREFERENCE_STORAGE_KEYS = {
  palette: "cbos-theme-palette",
  themeMode: "warehouse-os-theme",
  language: "cbos-language",
} as const;
