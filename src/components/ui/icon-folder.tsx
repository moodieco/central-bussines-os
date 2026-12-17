"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  Building2,
  ClipboardList,
  Factory,
  FileSpreadsheet,
  GitCompareArrows,
  KeyRound,
  Landmark,
  Layers,
  Package,
  QrCode,
  Receipt,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AppKey } from "@/types/domain";

export interface FolderMiniIcon {
  id: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
}

export const DEFAULT_ICONS: Record<AppKey, FolderMiniIcon[]> = {
  warehouse: [
    { id: "wh-stock", icon: Package, label: "Inventory" },
    { id: "wh-in", icon: ArrowDownLeft, label: "Stock In" },
    { id: "wh-out", icon: QrCode, label: "Outbound" },
  ],
  finance: [
    { id: "fin-cash", icon: Wallet, label: "Cash & Bank" },
    { id: "fin-acc", icon: FileSpreadsheet, label: "Accounting" },
    { id: "fin-tx", icon: Receipt, label: "Transactions" },
  ],
  production: [
    { id: "prd-ord", icon: ClipboardList, label: "Orders" },
    { id: "prd-fab", icon: Layers, label: "Fabrics" },
    { id: "prd-trk", icon: GitCompareArrows, label: "Tracking" },
  ],
  payroll: [
    { id: "pay-sal", icon: Wallet, label: "Gaji" },
    { id: "pay-perf", icon: TrendingUp, label: "Performa" },
    { id: "pay-hist", icon: FileSpreadsheet, label: "Histori" },
  ],
  control: [
    { id: "ctrl-usr", icon: Users, label: "Users" },
    { id: "ctrl-role", icon: KeyRound, label: "Roles" },
    { id: "ctrl-org", icon: Building2, label: "Organization" },
  ],
};

const APP_FOLDER_THEME: Record<
  AppKey,
  {
    folderTab: string;
    folderBody: string;
    iconBg: string;
    miniBg: string;
    hoverBorder: string;
  }
> = {
  warehouse: {
    folderTab: "bg-bento-yellow/90 border-amber-300/60 dark:border-amber-500/30",
    folderBody: "bg-card hover:bg-bento-yellow/20",
    iconBg: "bg-bento-yellow text-zinc-900 dark:text-amber-100",
    miniBg: "bg-bento-yellow/80 text-zinc-900 dark:text-amber-100",
    hoverBorder: "hover:border-amber-400/70",
  },
  finance: {
    folderTab: "bg-bento-mint/90 border-emerald-300/60 dark:border-emerald-500/30",
    folderBody: "bg-card hover:bg-bento-mint/20",
    iconBg: "bg-bento-mint text-emerald-900 dark:text-emerald-100",
    miniBg: "bg-bento-mint/80 text-emerald-900 dark:text-emerald-100",
    hoverBorder: "hover:border-emerald-400/70",
  },
  production: {
    folderTab: "bg-bento-coral/90 border-rose-300/60 dark:border-rose-500/30",
    folderBody: "bg-card hover:bg-bento-coral/20",
    iconBg: "bg-bento-coral text-rose-900 dark:text-rose-100",
    miniBg: "bg-bento-coral/80 text-rose-900 dark:text-rose-100",
    hoverBorder: "hover:border-rose-400/70",
  },
  control: {
    folderTab: "bg-bento-violet/90 border-violet-300/60 dark:border-violet-500/30",
    folderBody: "bg-card hover:bg-bento-violet/20",
    iconBg: "bg-bento-violet text-violet-900 dark:text-violet-100",
    miniBg: "bg-bento-violet/80 text-violet-900 dark:text-violet-100",
    hoverBorder: "hover:border-violet-400/70",
  },
  payroll: {
    folderTab: "bg-sky-200/90 border-sky-300/60 dark:bg-sky-900/60 dark:border-sky-500/30",
    folderBody: "bg-card hover:bg-sky-500/10",
    iconBg: "bg-sky-100 text-sky-900 dark:bg-sky-900 dark:text-sky-100",
    miniBg: "bg-sky-100/80 text-sky-900 dark:bg-sky-900/80 dark:text-sky-100",
    hoverBorder: "hover:border-sky-400/70",
  },
};

const MAIN_APP_ICONS: Record<AppKey, React.ComponentType<{ className?: string }>> = {
  warehouse: Boxes,
  finance: Landmark,
  production: Factory,
  payroll: Wallet,
  control: ShieldCheck,
};

export interface IconFolderProps {
  appKey: AppKey;
  name: string;
  description: string;
  href: string;
  icons?: FolderMiniIcon[];
  index?: number;
}

export function IconFolder({
  appKey,
  name,
  description,
  href,
  icons,
}: IconFolderProps) {
  const [hovered, setHovered] = useState(false);
  const theme = APP_FOLDER_THEME[appKey] ?? APP_FOLDER_THEME.warehouse;
  const MainIcon = MAIN_APP_ICONS[appKey] ?? Boxes;
  const miniIcons = icons ?? DEFAULT_ICONS[appKey] ?? DEFAULT_ICONS.warehouse;

  return (
    <div className="h-full">
      <Link
        href={href}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        className={cn(
          "group relative flex flex-col justify-between h-full rounded-[24px] border border-border/80 p-6 shadow-surface transition-all duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring",
          theme.folderBody,
          theme.hoverBorder,
          "hover:-translate-y-1 hover:shadow-surface-raised"
        )}
      >
        {/* Interactive Folder Graphic */}
        <div className="relative pt-3 pb-5 flex items-center justify-center">
          {/* Folder back tab */}
          <div className="relative w-32 h-24">
            <div
              className={cn(
                "absolute top-0 left-2 h-5 w-14 rounded-t-xl border border-b-0 transition-transform duration-200",
                theme.folderTab
              )}
            />

            {/* Fanned-out miniature module cards (CSS-only transforms for zero SSR hydration mismatch) */}
            <div className="absolute inset-x-0 top-2 flex items-center justify-center">
              {miniIcons.slice(0, 3).map((item, idx) => {
                const Mini = item.icon;
                const posClass =
                  idx === 0
                    ? hovered
                      ? "-translate-x-6 -translate-y-3 -rotate-12 scale-100"
                      : "-translate-x-3 -translate-y-0.5 -rotate-3 scale-90"
                    : idx === 1
                    ? hovered
                      ? "translate-x-0 -translate-y-4 rotate-0 scale-100"
                      : "translate-x-0 -translate-y-1 rotate-0 scale-90"
                    : hovered
                    ? "translate-x-6 -translate-y-3 rotate-12 scale-100"
                    : "translate-x-3 -translate-y-0.5 rotate-3 scale-90";
                return (
                  <div
                    key={item.id}
                    title={item.label}
                    className={cn(
                      "absolute h-10 w-10 rounded-xl border border-border/70 shadow-sm flex items-center justify-center transition-transform duration-200 ease-out",
                      theme.miniBg,
                      posClass
                    )}
                  >
                    <Mini className="h-4 w-4" />
                  </div>
                );
              })}
            </div>

            {/* Folder front pocket */}
            <div
              className={cn(
                "relative z-10 mt-3 h-[76px] w-full rounded-2xl border border-border/80 bg-card/95 backdrop-blur-sm shadow-surface flex items-center justify-center transition-transform duration-200",
                hovered ? "scale-[1.02]" : ""
              )}
            >
              <div
                className={cn(
                  "h-11 w-11 rounded-2xl flex items-center justify-center shadow-xs",
                  theme.iconBg
                )}
              >
                <MainIcon className="h-5 w-5" />
              </div>
            </div>
          </div>
        </div>

        {/* App Label & Description */}
        <div className="space-y-1.5 text-center">
          <div className="inline-flex items-center justify-center gap-1.5">
            <h2 className="text-base font-bold tracking-tight text-foreground">
              {name}
            </h2>
            <ArrowUpRight className="h-4 w-4 text-muted-foreground opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all" />
          </div>
          <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
            {description}
          </p>
        </div>
      </Link>
    </div>
  );
}
