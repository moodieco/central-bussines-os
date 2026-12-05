"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { CORBEL_EASING } from "@/components/motion/MotionPrimitives";

export interface BentoBarPoint {
  label: string;
  value: number;
  secondaryValue?: number;
  hint?: string;
}

/**
 * Corbel-inspired Soft Bento vertical rounded bar chart with travelling lens highlight,
 * keyboard focus support, and palette-aware tooltip.
 */
export function BentoBarChart({
  data,
  primaryColor = "hsl(var(--chart-1))",
  secondaryColor = "hsl(var(--chart-2) / 0.55)",
  formatValue,
  primaryLabel,
  secondaryLabel,
  heightClass = "h-36",
}: {
  data: BentoBarPoint[];
  primaryColor?: string;
  secondaryColor?: string;
  formatValue?: (v: number) => string;
  primaryLabel?: string;
  secondaryLabel?: string;
  heightClass?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const reduced = useReducedMotion();
  const { formatNumber, t } = usePreferences();

  const fmt = formatValue ?? ((v: number) => formatNumber(v));
  const pLabel = primaryLabel ?? t("charts.primary");
  const sLabel = secondaryLabel ?? t("charts.comparison");

  if (!data || data.length === 0) {
    return (
      <div
        className={cn(
          "flex items-center justify-center text-xs text-muted-foreground",
          heightClass
        )}
      >
        {t("charts.noChartData")}
      </div>
    );
  }

  const maxVal = Math.max(
    1,
    ...data.map((d) => Math.max(d.value, d.secondaryValue ?? 0))
  );

  return (
    <div className="relative flex flex-col gap-2 w-full">
      <div
        className={cn(
          "relative flex items-end gap-1.5 sm:gap-2 pt-5",
          heightClass
        )}
      >
        {/* Subtle horizontal gridlines */}
        <div className="pointer-events-none absolute inset-x-0 top-5 bottom-0 flex flex-col justify-between">
          <div className="border-t border-dashed border-border/50 w-full" />
          <div className="border-t border-dashed border-border/40 w-full" />
          <div className="border-t border-border/60 w-full" />
        </div>

        {data.map((d, idx) => {
          const h1 = Math.max(4, Math.round((d.value / maxVal) * 100));
          const hasSecondary = typeof d.secondaryValue === "number";
          const h2 = hasSecondary
            ? Math.max(4, Math.round(((d.secondaryValue ?? 0) / maxVal) * 100))
            : 0;
          const isHovered = hoveredIdx === idx;

          return (
            <div
              key={`${d.label}-${idx}`}
              tabIndex={0}
              role="img"
              aria-label={`${d.label}: ${pLabel} ${fmt(d.value)}${
                hasSecondary ? `, ${sLabel} ${fmt(d.secondaryValue ?? 0)}` : ""
              }`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx(null)}
              className="relative flex-1 h-full flex flex-col justify-end items-center group cursor-default min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
            >
              {/* Travelling Lens Highlight */}
              {isHovered && (
                <motion.div
                  layoutId="bento-bar-lens"
                  transition={{
                    duration: reduced ? 0 : 0.18,
                    ease: CORBEL_EASING.EXPO,
                  }}
                  className="pointer-events-none absolute inset-x-0.5 inset-y-0 rounded-xl bg-accent/60 border border-border/50"
                />
              )}

              {isHovered && (
                <div className="absolute -top-2 z-20 -translate-y-full whitespace-nowrap rounded-xl bg-popover/95 backdrop-blur border border-border/80 px-2.5 py-1.5 text-[11px] shadow-surface-raised pointer-events-none">
                  <p className="font-semibold text-foreground">{d.label}</p>
                  <p className="text-muted-foreground tabular-nums">
                    {pLabel}:{" "}
                    <span className="font-semibold text-foreground">
                      {fmt(d.value)}
                    </span>
                  </p>
                  {hasSecondary && (
                    <p className="text-muted-foreground tabular-nums">
                      {sLabel}:{" "}
                      <span className="font-semibold text-foreground">
                        {fmt(d.secondaryValue ?? 0)}
                      </span>
                    </p>
                  )}
                  {d.hint && (
                    <p className="text-[10px] text-muted-foreground mt-0.5">
                      {d.hint}
                    </p>
                  )}
                </div>
              )}

              <div className="relative z-10 w-full h-full flex items-end justify-center gap-1 px-0.5">
                <motion.div
                  initial={reduced ? false : { height: 0 }}
                  animate={{ height: `${h1}%` }}
                  transition={{
                    duration: reduced ? 0 : 0.42,
                    delay: reduced ? 0 : Math.min(idx * 0.03, 0.2),
                    ease: CORBEL_EASING.EXPO,
                  }}
                  style={{ backgroundColor: primaryColor }}
                  className={cn(
                    "w-full max-w-[18px] rounded-t-lg transition-opacity duration-150",
                    isHovered ? "opacity-100" : "opacity-85"
                  )}
                />
                {hasSecondary && (
                  <motion.div
                    initial={reduced ? false : { height: 0 }}
                    animate={{ height: `${h2}%` }}
                    transition={{
                      duration: reduced ? 0 : 0.42,
                      delay: reduced ? 0 : Math.min(idx * 0.03 + 0.04, 0.24),
                      ease: CORBEL_EASING.EXPO,
                    }}
                    style={{ backgroundColor: secondaryColor }}
                    className={cn(
                      "w-full max-w-[14px] rounded-t-lg transition-opacity duration-150",
                      isHovered ? "opacity-100" : "opacity-75"
                    )}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Labels */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        {data.map((d, idx) => (
          <span
            key={`lbl-${d.label}-${idx}`}
            className={cn(
              "flex-1 text-center text-[10px] truncate tabular-nums transition-colors",
              hoveredIdx === idx
                ? "text-foreground font-semibold"
                : "text-muted-foreground"
            )}
          >
            {d.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Minimalist SVG sparkline / smooth area chart for KPI & Trend widgets.
 */
export function BentoSparkline({
  values,
  strokeColor = "hsl(var(--chart-1))",
  height = 44,
}: {
  values: number[];
  strokeColor?: string;
  height?: number;
}) {
  const reduced = useReducedMotion();

  if (!values || values.length < 2) {
    return null;
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const w = 160;
  const h = height;
  const pad = 4;

  const pts = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - min) / range) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const polyline = pts.join(" ");
  const area = `${pad},${h - pad} ${polyline} ${w - pad},${h - pad}`;

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full overflow-visible"
      style={{ height }}
      preserveAspectRatio="none"
    >
      <polygon points={area} fill={strokeColor} fillOpacity={0.12} />
      <motion.polyline
        initial={reduced ? false : { pathLength: 0, opacity: 0.4 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: reduced ? 0 : 0.6, ease: CORBEL_EASING.EXPO }}
        fill="none"
        stroke={strokeColor}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polyline}
      />
    </svg>
  );
}

/**
 * Segmented Bento progress bar for breakdowns / ratios.
 */
export function BentoSegmentedBar({
  segments,
}: {
  segments: Array<{ label: string; value: number; colorClass: string }>;
}) {
  const { formatNumber } = usePreferences();
  const reduced = useReducedMotion();
  const total = segments.reduce((s, seg) => s + Math.max(0, seg.value), 0);

  if (total <= 0) {
    return <div className="h-2.5 w-full rounded-full bg-muted" />;
  }

  return (
    <div className="space-y-2">
      <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden flex gap-0.5">
        {segments.map((seg) => {
          const pct = (Math.max(0, seg.value) / total) * 100;
          if (pct <= 0) return null;
          return (
            <motion.div
              key={seg.label}
              initial={reduced ? false : { width: 0 }}
              animate={{ width: `${pct}%` }}
              transition={{ duration: reduced ? 0 : 0.45, ease: CORBEL_EASING.EXPO }}
              className={cn(
                "h-full first:rounded-l-full last:rounded-r-full",
                seg.colorClass
              )}
              title={`${seg.label}: ${formatNumber(seg.value)} (${Math.round(pct)}%)`}
            />
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        {segments.map((seg) => (
          <span key={seg.label} className="inline-flex items-center gap-1.5">
            <span className={cn("h-2 w-2 rounded-full", seg.colorClass)} />
            <span>{seg.label}</span>
            <span className="font-semibold text-foreground tabular-nums">
              {formatNumber(seg.value)}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Corbel-inspired Semi-Circle Performance Gauge.
 * Only use with real business target / completion ratios.
 */
export function BentoSemiGauge({
  value,
  max = 100,
  label,
  sublabel,
  strokeColor = "hsl(var(--chart-1))",
}: {
  value: number;
  max?: number;
  label: string;
  sublabel?: string;
  strokeColor?: string;
}) {
  const reduced = useReducedMotion();
  const { formatNumber } = usePreferences();
  const clamped = Math.max(0, Math.min(max, value));
  const pct = max > 0 ? clamped / max : 0;

  const r = 52;
  const cx = 64;
  const cy = 62;
  const circumference = Math.PI * r;
  const dashOffset = circumference * (1 - pct);

  return (
    <div className="flex flex-col items-center justify-center">
      <div className="relative w-32 h-20">
        <svg viewBox="0 0 128 72" className="w-full h-full overflow-visible">
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            fill="none"
            stroke="hsl(var(--muted))"
            strokeWidth="10"
            strokeLinecap="round"
          />
          <motion.path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            fill="none"
            stroke={strokeColor}
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={reduced ? false : { strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: dashOffset }}
            transition={{ duration: reduced ? 0 : 0.7, ease: CORBEL_EASING.EXPO }}
          />
        </svg>
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center">
          <span className="text-lg font-bold text-foreground tabular-nums leading-none">
            {formatNumber(Math.round(pct * 100))}%
          </span>
          <span className="text-[10px] text-muted-foreground mt-0.5 truncate max-w-[110px]">
            {label}
          </span>
        </div>
      </div>
      {sublabel && (
        <p className="text-[11px] text-muted-foreground mt-1 text-center">
          {sublabel}
        </p>
      )}
    </div>
  );
}

const DONUT_COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
];

/**
 * Corbel-inspired Interactive Donut / Ring Chart.
 */
export function BentoDonutChart({
  segments,
  centerLabel,
  formatValue,
}: {
  segments: Array<{ label: string; value: number }>;
  centerLabel?: string;
  formatValue?: (v: number) => string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const { formatNumber, t } = usePreferences();
  const fmt = formatValue ?? ((v: number) => formatNumber(v));

  const valid = segments.filter((s) => s.value > 0);
  const total = valid.reduce((sum, s) => sum + s.value, 0);

  if (valid.length === 0 || total <= 0) {
    return (
      <div className="flex items-center justify-center h-28 text-xs text-muted-foreground">
        {t("charts.noChartData")}
      </div>
    );
  }

  const r = 36;
  const circumference = 2 * Math.PI * r;
  let cumulative = 0;

  return (
    <div className="flex items-center gap-4">
      <div className="relative h-24 w-24 shrink-0">
        <svg viewBox="0 0 96 96" className="h-full w-full -rotate-90">
          {valid.map((seg, idx) => {
            const fraction = seg.value / total;
            const dash = fraction * circumference;
            const offset = -cumulative * circumference;
            cumulative += fraction;
            const isHovered = hoveredIdx === idx;
            return (
              <circle
                key={seg.label}
                cx="48"
                cy="48"
                r={r}
                fill="none"
                stroke={DONUT_COLORS[idx % DONUT_COLORS.length]}
                strokeWidth={isHovered ? 13 : 10}
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={offset}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="transition-all duration-150 cursor-pointer"
              />
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-xs font-bold text-foreground tabular-nums leading-tight">
            {hoveredIdx !== null
              ? `${Math.round((valid[hoveredIdx].value / total) * 100)}%`
              : fmt(total)}
          </span>
          <span className="text-[9px] text-muted-foreground truncate max-w-[54px]">
            {hoveredIdx !== null
              ? valid[hoveredIdx].label
              : centerLabel ?? t("charts.total")}
          </span>
        </div>
      </div>

      <div className="flex-1 min-w-0 space-y-1.5">
        {valid.slice(0, 5).map((seg, idx) => {
          const pct = Math.round((seg.value / total) * 100);
          return (
            <div
              key={seg.label}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className={cn(
                "flex items-center justify-between gap-2 rounded-lg px-1.5 py-0.5 text-[11px] transition-colors cursor-default",
                hoveredIdx === idx ? "bg-muted" : ""
              )}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <span
                  style={{
                    backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length],
                  }}
                  className="h-2 w-2 rounded-full shrink-0"
                />
                <span className="truncate text-muted-foreground">
                  {seg.label}
                </span>
              </span>
              <span className="font-semibold text-foreground tabular-nums shrink-0">
                {fmt(seg.value)} ({pct}%)
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
