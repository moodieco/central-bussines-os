"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Check,
  Globe,
  Laptop,
  Loader2,
  Moon,
  Palette,
  Sun,
  User as UserIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ROLE_LABELS } from "@/lib/auth/rbac";
import type { UserProfile } from "@/types/domain";
import {
  PALETTE_DEFINITIONS,
  type AppLanguage,
  type ThemeMode,
} from "@/lib/preferences/types";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { MotionSection } from "@/components/motion/MotionPrimitives";

type SettingsTab = "appearance" | "language" | "account";

export function SettingsView({
  profile,
  email,
}: {
  profile: UserProfile;
  email: string | null;
}) {
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as SettingsTab) || "appearance";
  const [activeTab, setActiveTab] = useState<SettingsTab>(
    ["appearance", "language", "account"].includes(initialTab)
      ? initialTab
      : "appearance"
  );

  const {
    palette,
    themeMode,
    language,
    saveStatus,
    saveError,
    setPalette,
    setThemeMode,
    setLanguage,
    t,
  } = usePreferences();

  const tabs: Array<{
    id: SettingsTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "appearance", label: t("settings.tabAppearance"), icon: Palette },
    { id: "language", label: t("settings.tabLanguage"), icon: Globe },
    { id: "account", label: t("settings.tabAccount"), icon: UserIcon },
  ];

  const themeModes: Array<{
    id: ThemeMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "light", label: t("settings.modeLight"), icon: Sun },
    { id: "dark", label: t("settings.modeDark"), icon: Moon },
    { id: "system", label: t("settings.modeSystem"), icon: Laptop },
  ];

  const languages: Array<{
    id: AppLanguage;
    title: string;
    desc: string;
    badge: string;
  }> = [
    {
      id: "id",
      title: t("settings.languageId"),
      desc: t("settings.languageIdDesc"),
      badge: "ID",
    },
    {
      id: "en",
      title: t("settings.languageEn"),
      desc: t("settings.languageEnDesc"),
      badge: "EN",
    },
  ];

  return (
    <MotionSection className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {t("settings.pageTitle")}
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {t("settings.pageSubtitle")}
          </p>
        </div>

        {/* Save Status Feedback */}
        <div aria-live="polite" className="shrink-0">
          {saveStatus === "saving" && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t("common.saving")}
            </span>
          )}
          {saveStatus === "saved" && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-3 py-1.5 text-xs font-semibold text-success">
              <Check className="h-3.5 w-3.5" />
              {t("common.saved")}
            </span>
          )}
          {saveStatus === "error" && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive">
              <AlertCircle className="h-3.5 w-3.5" />
              {saveError || t("common.saveFailed")}
            </span>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="inline-flex flex-wrap gap-1.5 rounded-2xl border border-border bg-card p-1.5 shadow-surface">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-all",
                active
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/70"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Appearance Tab */}
      {activeTab === "appearance" && (
        <div className="space-y-6">
          {/* 4-Palette Selector */}
          <div className="rounded-[20px] border border-border/80 bg-card p-6 shadow-surface space-y-4">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                {t("settings.appearanceTitle")}
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t("settings.appearanceDesc")}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {PALETTE_DEFINITIONS.map((item) => {
                const selected = palette === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void setPalette(item.id)}
                    aria-pressed={selected}
                    className={cn(
                      "group relative flex flex-col items-start gap-3 rounded-2xl border p-4 text-left transition-all",
                      selected
                        ? "border-primary bg-accent/40 ring-2 ring-primary/25 shadow-sm"
                        : "border-border/80 bg-background/50 hover:border-border hover:bg-muted/40"
                    )}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="text-sm font-semibold text-foreground">
                        {item.name}
                      </span>
                      <span
                        className={cn(
                          "h-5 w-5 rounded-full flex items-center justify-center transition-colors",
                          selected
                            ? "bg-primary text-primary-foreground"
                            : "border border-border bg-card"
                        )}
                      >
                        {selected && <Check className="h-3 w-3" />}
                      </span>
                    </div>

                    {/* Corbel-style 4-color swatch bar */}
                    <div className="flex items-center gap-1.5 w-full">
                      {item.swatches.map((hex, idx) => (
                        <span
                          key={idx}
                          style={{ backgroundColor: hex }}
                          className="h-7 flex-1 rounded-lg border border-black/10 dark:border-white/10 shadow-xs"
                        />
                      ))}
                    </div>

                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      {language === "en" ? item.descriptionEn : item.descriptionId}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Theme Mode Selector */}
          <div className="rounded-[20px] border border-border/80 bg-card p-6 shadow-surface space-y-4">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                {t("settings.themeModeTitle")}
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t("settings.themeModeDesc")}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {themeModes.map((mode) => {
                const Icon = mode.icon;
                const selected = themeMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => void setThemeMode(mode.id)}
                    aria-pressed={selected}
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition-all",
                      selected
                        ? "border-primary bg-accent/40 ring-2 ring-primary/25 shadow-sm"
                        : "border-border/80 bg-background/50 hover:bg-muted/40"
                    )}
                  >
                    <span className="flex items-center gap-2.5">
                      <span
                        className={cn(
                          "h-8 w-8 rounded-xl flex items-center justify-center",
                          selected
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground"
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="text-sm font-semibold text-foreground">
                        {mode.label}
                      </span>
                    </span>
                    {selected && <Check className="h-4 w-4 text-primary" />}
                  </button>
                );
              })}
            </div>

            <p className="text-[11px] text-muted-foreground">
              {t("settings.livePreviewNote")}
            </p>
          </div>
        </div>
      )}

      {/* Language Tab */}
      {activeTab === "language" && (
        <div className="rounded-[20px] border border-border/80 bg-card p-6 shadow-surface space-y-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              {t("settings.languageTitle")}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t("settings.languageDesc")}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {languages.map((lang) => {
              const selected = language === lang.id;
              return (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => void setLanguage(lang.id)}
                  aria-pressed={selected}
                  className={cn(
                    "flex items-start justify-between gap-3 rounded-2xl border p-4 text-left transition-all",
                    selected
                      ? "border-primary bg-accent/40 ring-2 ring-primary/25 shadow-sm"
                      : "border-border/80 bg-background/50 hover:bg-muted/40"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={cn(
                        "h-9 w-9 rounded-xl flex items-center justify-center text-xs font-bold shrink-0",
                        selected
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground"
                      )}
                    >
                      {lang.badge}
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        {lang.title}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {lang.desc}
                      </p>
                    </div>
                  </div>
                  {selected && (
                    <Check className="h-4 w-4 text-primary shrink-0 mt-1" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Account Tab */}
      {activeTab === "account" && (
        <div className="rounded-[20px] border border-border/80 bg-card p-6 shadow-surface space-y-4">
          <h2 className="text-base font-semibold text-foreground">
            {t("profile.accountInfo")}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div className="rounded-xl border border-border/70 bg-background/50 p-3.5">
              <p className="text-[11px] font-medium text-muted-foreground">
                {t("profile.email")}
              </p>
              <p className="font-semibold text-foreground mt-0.5">
                {email || "—"}
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-background/50 p-3.5">
              <p className="text-[11px] font-medium text-muted-foreground">
                {t("profile.role")}
              </p>
              <p className="font-semibold text-foreground mt-0.5">
                {ROLE_LABELS[profile.role]}
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-background/50 p-3.5">
              <p className="text-[11px] font-medium text-muted-foreground">
                {t("profile.position")}
              </p>
              <p className="font-semibold text-foreground mt-0.5">
                {profile.position_title || "—"}
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-background/50 p-3.5">
              <p className="text-[11px] font-medium text-muted-foreground">
                {t("profile.employeeCode")}
              </p>
              <p className="font-semibold text-foreground mt-0.5">
                {profile.employee_code || "—"}
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-background/50 p-3.5">
              <p className="text-[11px] font-medium text-muted-foreground">
                {t("profile.status")}
              </p>
              <p className="font-semibold text-success mt-0.5">
                {profile.is_active ? t("common.active") : t("common.inactive")}
              </p>
            </div>
          </div>
        </div>
      )}
    </MotionSection>
  );
}
