"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Boxes, Landmark, ShieldCheck, ShoppingBag } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AppKey, PlatformApp } from "@/types/domain";

const APP_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Boxes,
  Landmark,
  ShieldCheck,
  ShoppingBag,
};

const APP_STYLES: Record<
  AppKey,
  { bg: string; text: string; ring: string; dot: string }
> = {
  warehouse: {
    bg: "bg-bento-yellow text-zinc-900 dark:text-amber-100 border border-amber-300/60 dark:border-amber-500/30",
    text: "text-zinc-900 dark:text-amber-300",
    ring: "ring-amber-400/40 border-amber-400/50 bg-bento-yellow/40",
    dot: "bg-amber-500",
  },
  finance: {
    bg: "bg-bento-mint text-emerald-900 dark:text-emerald-100 border border-emerald-300/60 dark:border-emerald-500/30",
    text: "text-emerald-700 dark:text-emerald-300",
    ring: "ring-emerald-400/40 border-emerald-400/50 bg-bento-mint/40",
    dot: "bg-emerald-500",
  },
  control: {
    bg: "bg-bento-violet text-violet-900 dark:text-violet-100 border border-violet-300/60 dark:border-violet-500/30",
    text: "text-violet-700 dark:text-violet-300",
    ring: "ring-violet-400/40 border-violet-400/50 bg-bento-violet/40",
    dot: "bg-violet-500",
  },
  sales: {
    bg: "bg-bento-coral text-rose-900 dark:text-rose-100 border border-rose-300/60 dark:border-rose-500/30",
    text: "text-rose-700 dark:text-rose-300",
    ring: "ring-rose-400/40 border-rose-400/50 bg-bento-coral/40",
    dot: "bg-rose-500",
  },
};

interface AppLauncherProps {
  apps: PlatformApp[];
  activeApp: AppKey;
}

export function AppLauncher({ apps, activeApp }: AppLauncherProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    if (open) {
      document.addEventListener("mousedown", handleOutside);
      document.addEventListener("keydown", handleEsc);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Buka App Launcher"
        title="Central Business OS — Switch App"
        className={cn(
          "h-9 w-9 rounded-lg flex items-center justify-center border transition-colors",
          open
            ? "bg-muted border-border text-foreground"
            : "bg-card border-border/80 text-muted-foreground hover:bg-muted/80 hover:text-foreground"
        )}
      >
        <svg
          viewBox="0 0 20 20"
          fill="currentColor"
          className="h-4 w-4"
          aria-hidden="true"
        >
          <circle cx="4" cy="4" r="1.5" />
          <circle cx="10" cy="4" r="1.5" />
          <circle cx="16" cy="4" r="1.5" />
          <circle cx="4" cy="10" r="1.5" />
          <circle cx="10" cy="10" r="1.5" />
          <circle cx="16" cy="10" r="1.5" />
          <circle cx="4" cy="16" r="1.5" />
          <circle cx="10" cy="16" r="1.5" />
          <circle cx="16" cy="16" r="1.5" />
        </svg>
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-[360px] rounded-2xl bg-popover text-popover-foreground border border-border shadow-surface-raised p-4 z-50">
          <div className="flex items-center justify-between pb-3 mb-3 border-b border-border/70">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Central Business OS
              </p>
              <p className="text-sm font-semibold text-foreground">
                Pilih Aplikasi
              </p>
            </div>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground tabular-nums">
              {apps.length} Aktif
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            {apps.map((app) => {
              const Icon = APP_ICONS[app.icon] ?? Boxes;
              const style = APP_STYLES[app.key] ?? APP_STYLES.warehouse;
              const isCurrent = app.key === activeApp;

              return (
                <Link
                  key={app.key}
                  href={app.base_path}
                  onClick={() => setOpen(false)}
                  className={cn(
                    "group flex flex-col items-center text-center p-3 rounded-xl border transition-all",
                    isCurrent
                      ? `ring-2 ${style.ring}`
                      : "border-transparent hover:border-border hover:bg-muted/60"
                  )}
                >
                  <div
                    className={cn(
                      "h-10 w-10 rounded-xl flex items-center justify-center shadow-sm mb-2 transition-transform group-hover:scale-105",
                      style.bg
                    )}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="text-xs font-semibold text-foreground leading-tight">
                    {app.name}
                  </span>
                  <span
                    className={cn(
                      "text-[10px] mt-1 font-medium inline-flex items-center gap-1",
                      isCurrent ? style.text : "text-muted-foreground"
                    )}
                  >
                    {isCurrent && (
                      <span className={cn("h-1.5 w-1.5 rounded-full", style.dot)} />
                    )}
                    {isCurrent ? "Aktif" : "Buka"}
                  </span>
                </Link>
              );
            })}
          </div>

          {apps.length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">
              Tidak ada aplikasi yang diizinkan untuk akun ini.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
