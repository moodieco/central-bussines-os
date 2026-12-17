import type { AppKey } from "@/types/domain";

export type WidgetPeriod = "today" | "7d" | "30d" | "90d" | "all";
export type WidgetComparisonPeriod = "none" | "prev_period" | "prev_month";
export type WidgetChartType = "bar" | "line" | "list";
export type WidgetDisplayMode = "number" | "percentage" | "currency";
export type WidgetSizePresetId = "small" | "medium" | "large" | "wide";

export interface WidgetSizePreset {
  id: WidgetSizePresetId;
  label: string;
  caption: string;
  w: number;
  h: number;
  previewKind: "kpi" | "kpi-detail" | "chart" | "list" | "split";
}

export interface WidgetConfig {
  period?: WidgetPeriod;
  comparisonPeriod?: WidgetComparisonPeriod;
  category?: string;
  warehouseId?: string;
  sku?: string;
  status?: string;
  chartType?: WidgetChartType;
  displayMode?: WidgetDisplayMode;
  limit?: number;
}

export interface WidgetInstance {
  instanceId: string;
  widgetId: string;
  x: number; // 0..15 (16-column grid)
  y: number; // 0..N
  w: number; // 1..16
  h: number; // 1..8
  sizePreset?: WidgetSizePresetId;
  config?: WidgetConfig;
}

export type WidgetConfigField =
  | "period"
  | "comparisonPeriod"
  | "category"
  | "warehouseId"
  | "sku"
  | "status"
  | "chartType"
  | "displayMode"
  | "limit";

export interface WidgetDefinition {
  id: string;
  appKey: AppKey;
  title: string;
  category: string;
  description: string;
  defaultW: number;
  defaultH: number;
  minW: number;
  minH: number;
  maxW?: number;
  maxH?: number;
  defaultPreset?: WidgetSizePresetId;
  sizePresets?: WidgetSizePreset[];
  configFields?: WidgetConfigField[];
  defaultConfig?: WidgetConfig;
}

export const GRID_COLS = 16;

export const KPI_SIZE_PRESETS: WidgetSizePreset[] = [
  {
    id: "small",
    label: "Small",
    caption: "Kompak 2×2 · Ikon & angka utama",
    w: 2,
    h: 2,
    previewKind: "kpi",
  },
  {
    id: "medium",
    label: "Medium",
    caption: "Sedang 4×2 · Angka, rasio & tren",
    w: 4,
    h: 2,
    previewKind: "kpi-detail",
  },
  {
    id: "large",
    label: "Large",
    caption: "Besar 8×4 · Grafik detail & ringkasan",
    w: 8,
    h: 4,
    previewKind: "chart",
  },
];

export const WIDE_KPI_SIZE_PRESETS: WidgetSizePreset[] = [
  {
    id: "small",
    label: "Small",
    caption: "Kompak 3×2 · Nilai ringkas",
    w: 3,
    h: 2,
    previewKind: "kpi",
  },
  {
    id: "medium",
    label: "Medium",
    caption: "Sedang 4×2 · Angka utama & ringkasan",
    w: 4,
    h: 2,
    previewKind: "kpi-detail",
  },
  {
    id: "large",
    label: "Large",
    caption: "Besar 8×4 · Statistik lengkap & tren",
    w: 8,
    h: 4,
    previewKind: "chart",
  },
];

export const CHART_SIZE_PRESETS: WidgetSizePreset[] = [
  {
    id: "medium",
    label: "Medium",
    caption: "Sedang 5×3 · Grafik ringkas",
    w: 5,
    h: 3,
    previewKind: "chart",
  },
  {
    id: "large",
    label: "Large",
    caption: "Besar 8×4 · Grafik detail & metrik",
    w: 8,
    h: 4,
    previewKind: "chart",
  },
  {
    id: "wide",
    label: "Wide",
    caption: "Lebar 16×5 · Analitik penuh 1 baris",
    w: 16,
    h: 5,
    previewKind: "split",
  },
];

export const LIST_SIZE_PRESETS: WidgetSizePreset[] = [
  {
    id: "medium",
    label: "Medium",
    caption: "Sedang 5×3 · Daftar ringkas",
    w: 5,
    h: 3,
    previewKind: "list",
  },
  {
    id: "large",
    label: "Large",
    caption: "Besar 8×5 · Daftar lengkap & aksi",
    w: 8,
    h: 5,
    previewKind: "list",
  },
];

/**
 * Infers or returns the active size preset for a widget instance.
 * Backward compatible with legacy layouts that only store `w` and `h`.
 */
export function resolveWidgetSizePreset(
  def: WidgetDefinition,
  instance: WidgetInstance
): WidgetSizePresetId {
  const presets = def.sizePresets && def.sizePresets.length > 0 ? def.sizePresets : KPI_SIZE_PRESETS;
  if (instance.sizePreset && presets.some((p) => p.id === instance.sizePreset)) {
    return instance.sizePreset;
  }

  let best = presets[0];
  let bestDist = Infinity;
  for (const p of presets) {
    const dist = Math.abs(p.w - instance.w) + Math.abs(p.h - instance.h) * 1.5;
    if (dist < bestDist) {
      bestDist = dist;
      best = p;
    }
  }
  return best.id;
}

/**
 * Resolves any overlaps by packing widgets top-to-bottom, left-to-right
 * on a 16-column grid while preserving order.
 */
export function packLayout(items: WidgetInstance[]): WidgetInstance[] {
  const occupied = new Set<string>();
  const seenIds = new Set<string>();
  const packed: WidgetInstance[] = [];

  const isFree = (x: number, y: number, w: number, h: number) => {
    if (x < 0 || x + w > GRID_COLS) return false;
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < h; dy++) {
        if (occupied.has(`${x + dx},${y + dy}`)) return false;
      }
    }
    return true;
  };

  const mark = (x: number, y: number, w: number, h: number) => {
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < h; dy++) {
        occupied.add(`${x + dx},${y + dy}`);
      }
    }
  };

  for (let i = 0; i < items.length; i++) {
    const raw = items[i];
    let uniqueId = raw.instanceId || `${raw.widgetId}-${i}`;
    while (seenIds.has(uniqueId)) {
      uniqueId = `${raw.widgetId}-${i}-${seenIds.size}`;
    }
    seenIds.add(uniqueId);
    const w = Math.max(1, Math.min(GRID_COLS, raw.w));
    const h = Math.max(1, Math.min(8, raw.h));
    let placed = false;

    const startX = Math.max(0, Math.min(GRID_COLS - w, raw.x));
    const startY = Math.max(0, raw.y);
    if (isFree(startX, startY, w, h)) {
      mark(startX, startY, w, h);
      packed.push({ ...raw, instanceId: uniqueId, x: startX, y: startY, w, h });
      placed = true;
    }

    if (!placed) {
      for (let y = 0; y < 200 && !placed; y++) {
        for (let x = 0; x <= GRID_COLS - w; x++) {
          if (isFree(x, y, w, h)) {
            mark(x, y, w, h);
            packed.push({ ...raw, instanceId: uniqueId, x, y, w, h });
            placed = true;
            break;
          }
        }
      }
    }
  }

  return packed;
}
