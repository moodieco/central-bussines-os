import type { AppLanguage } from "@/lib/preferences/types";
import { DICTIONARIES, type TranslationKey } from "./dictionaries";

export function translate(
  language: AppLanguage,
  key: TranslationKey | string
): string {
  const [ns, field] = key.split(".");
  if (!ns || !field) return key;

  const dict = DICTIONARIES[language] ?? DICTIONARIES.id;
  const fallback = DICTIONARIES.id;

  return dict[ns]?.[field] ?? fallback[ns]?.[field] ?? key;
}

export function getLocaleCode(language: AppLanguage): string {
  return language === "en" ? "en-US" : "id-ID";
}

export function formatNumberLocale(
  value: number,
  language: AppLanguage = "id",
  options?: Intl.NumberFormatOptions
): string {
  return new Intl.NumberFormat(getLocaleCode(language), options).format(value);
}

export function formatCurrencyLocale(
  value: number,
  language: AppLanguage = "id",
  currency: string = "IDR"
): string {
  return new Intl.NumberFormat(getLocaleCode(language), {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatDateLocale(
  input: Date | string,
  language: AppLanguage = "id",
  options: Intl.DateTimeFormatOptions = {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  }
): string {
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return String(input);
  return new Intl.DateTimeFormat(getLocaleCode(language), options).format(date);
}

export { DICTIONARIES, type TranslationKey };
