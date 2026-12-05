"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePreferences } from "@/components/providers/PreferencesProvider";

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { resolvedTheme, setThemeMode, t } = usePreferences();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isDark = mounted ? resolvedTheme === "dark" : false;

  function toggleTheme() {
    void setThemeMode(isDark ? "light" : "dark");
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? t("settings.modeLight") : t("settings.modeDark")}
      title={isDark ? t("settings.modeLight") : t("settings.modeDark")}
      className={cn(
        "inline-flex items-center justify-center rounded-xl border border-border/80 bg-card text-muted-foreground hover:bg-muted/80 hover:text-foreground transition-colors",
        compact ? "h-9 w-9" : "gap-1.5 px-2.5 py-1.5 text-xs font-medium"
      )}
    >
      {isDark ? (
        <>
          <Sun className="h-4 w-4 text-amber-400" />
          {!compact && <span className="hidden sm:inline">{t("settings.modeLight")}</span>}
        </>
      ) : (
        <>
          <Moon className="h-4 w-4" />
          {!compact && <span className="hidden sm:inline">{t("settings.modeDark")}</span>}
        </>
      )}
    </button>
  );
}
