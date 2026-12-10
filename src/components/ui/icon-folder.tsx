"use client";

import { useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  Building2,
  ClipboardList,
  Factory,
  FileSpreadsheet,
  KeyRound,
  Landmark,
  Package,
  QrCode,
  Receipt,
  ShieldCheck,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AppKey } from "@/types/domain";
import { CORBEL_EASING } from "@/components/motion/MotionPrimitives";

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
    { id: "prd-dsp", icon: Truck, label: "Dispatch" },
    { id: "prd-fac", icon: Factory, label: "Production" },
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
};

const MAIN_APP_ICONS: Record<AppKey, React.ComponentType<{ className?: string }>> = {
  warehouse: Boxes,
  finance: Landmark,
  production: Factory,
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
  index = 0,
}: IconFolderProps) {
  const [hovered, setHovered] = useState(false);
  const reduced = useReducedMotion();
  const theme = APP_FOLDER_THEME[appKey] ?? APP_FOLDER_THEME.warehouse;
  const MainIcon = MAIN_APP_ICONS[appKey] ?? Boxes;
  const miniIcons = icons ?? DEFAULT_ICONS[appKey] ?? DEFAULT_ICONS.warehouse;

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: reduced ? 0 : 0.36,
        delay: reduced ? 0 : index * 0.06,
        ease: CORBEL_EASING.EXPO,
      }}
      className="h-full"
    >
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

            {/* Fanned-out miniature module cards */}
            <div className="absolute inset-x-0 top-2 flex items-center justify-center">
              {miniIcons.slice(0, 3).map((item, idx) => {
                const Mini = item.icon;
                const offsetX = idx === 0 ? -24 : idx === 1 ? 0 : 24;
                const rotate = idx === 0 ? -12 : idx === 1 ? 0 : 12;
                const liftY = hovered ? (idx === 1 ? -18 : -13) : idx === 1 ? -4 : -2;
                return (
                  <motion.div
                    key={item.id}
                    animate={
                      reduced
                        ? undefined
                        : {
                            x: hovered ? offsetX : offsetX * 0.45,
                            y: liftY,
                            rotate: hovered ? rotate : rotate * 0.35,
                            scale: hovered ? 1 : 0.9,
                          }
                    }
                    transition={{
                      duration: 0.24,
                      ease: CORBEL_EASING.EXPO,
                    }}
                    title={item.label}
                    className={cn(
                      "absolute h-10 w-10 rounded-xl border border-border/70 shadow-sm flex items-center justify-center",
                      theme.miniBg
                    )}
                  >
                    <Mini className="h-4 w-4" />
                  </motion.div>
                );
              })}
            </div>

            {/* Folder front pocket */}
            <div
              className={cn(
                "relative z-10 mt-3 h-[76px] w-full rounded-2xl border border-border/80 bg-card/95 backdrop-blur-sm shadow-surface flex items-center justify-center transition-transform duration-200",
                hovered && !reduced ? "scale-[1.02]" : ""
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
    </motion.div>
  );
}
