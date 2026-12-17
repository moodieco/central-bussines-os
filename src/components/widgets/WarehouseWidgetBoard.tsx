"use client";

import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  CheckSquare,
  Layers,
  Package,
  RefreshCw,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { DashboardWidgetBuilder } from "@/components/widgets/DashboardWidgetBuilder";
import {
  BentoBarChart,
  BentoDonutChart,
  BentoSegmentedBar,
  BentoSparkline,
} from "@/components/widgets/BentoCharts";
import { AnimatedCountUp } from "@/components/motion/MotionPrimitives";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Badge } from "@/components/ui/badge";
import { formatDateTime, formatIDR } from "@/lib/core/format";
import {
  CHART_SIZE_PRESETS,
  KPI_SIZE_PRESETS,
  LIST_SIZE_PRESETS,
  resolveWidgetSizePreset,
  WIDE_KPI_SIZE_PRESETS,
  type WidgetDefinition,
  type WidgetInstance,
} from "@/lib/widgets/types";

export interface WarehouseWidgetData {
  totalInventory: number;
  activeSkuCount: number;
  totalProductsCount: number;
  inventoryValue: number;
  lowStockCount: number;
  outOfStockCount: number;
  overstockCount: number;
  stockInToday: number;
  stockOutToday: number;
  stockIn30d: number;
  stockOut30d: number;
  pendingAdjustments: number;
  pendingFinishing: number;
  categoryBreakdown: Array<{ category: string; units: number }>;
  dailyMovement: Array<{ date: string; inQty: number; outQty: number }>;
  outboundByCategory: Array<{ category: string; units: number }>;
  topMovingProducts: Array<{ sku: string; name: string; outQty: number }>;
  slowMovingProducts: Array<{ sku: string; name: string; qty: number }>;
  topCmtProducts?: Array<{
    label: string;
    qty: number;
    orderCount?: number;
    orderedQty?: number;
    receivedQty?: number;
    remainingQty?: number;
  }>;
  lowStockItems: Array<{
    sku: string;
    product_name: string;
    variant_label: string;
    qty: number;
    threshold: number;
  }>;
  recentMovements: Array<{
    sku: string;
    user_name: string;
    quantity_delta: number;
    created_at: string;
  }>;
}

export const WAREHOUSE_WIDGET_DEFINITIONS: WidgetDefinition[] = [
  {
    id: "wh_total_inventory",
    appKey: "warehouse",
    title: "Total Inventory",
    category: "Inventory",
    description: "Total unit stok siap jual di seluruh SKU aktif",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
    configFields: ["displayMode"],
  },
  {
    id: "wh_total_sku",
    appKey: "warehouse",
    title: "Total SKU Aktif",
    category: "Inventory",
    description: "Jumlah varian SKU aktif terdaftar",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "wh_total_products",
    appKey: "warehouse",
    title: "Total Products",
    category: "Inventory",
    description: "Jumlah master produk aktif",
    defaultW: 2,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "small",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "wh_inventory_value",
    appKey: "warehouse",
    title: "Inventory Value",
    category: "Inventory",
    description: "Nilai aset persediaan berdasarkan batch cost historis",
    defaultW: 4,
    defaultH: 2,
    minW: 4,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: WIDE_KPI_SIZE_PRESETS,
  },
  {
    id: "wh_out_of_stock",
    appKey: "warehouse",
    title: "Out of Stock",
    category: "Inventory",
    description: "Jumlah SKU dengan stok 0 pcs",
    defaultW: 2,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "small",
    sizePresets: KPI_SIZE_PRESETS,
    configFields: ["displayMode"],
  },
  {
    id: "wh_overstock",
    appKey: "warehouse",
    title: "Overstock",
    category: "Inventory",
    description: "Jumlah SKU dengan stok berlebih di atas batas aman",
    defaultW: 2,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "small",
    sizePresets: KPI_SIZE_PRESETS,
    configFields: ["displayMode"],
  },
  {
    id: "wh_stock_in_today",
    appKey: "warehouse",
    title: "Stock In",
    category: "Stock Movement",
    description: "Total barang masuk (hari ini / 30 hari)",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
    configFields: ["period"],
    defaultConfig: { period: "today" },
  },
  {
    id: "wh_stock_out_today",
    appKey: "warehouse",
    title: "Stock Out",
    category: "Stock Movement",
    description: "Total barang keluar (hari ini / 30 hari)",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
    configFields: ["period"],
    defaultConfig: { period: "today" },
  },
  {
    id: "wh_stock_movement",
    appKey: "warehouse",
    title: "Stock Movement",
    category: "Stock Movement",
    description: "Tren pergerakan stok harian dalam 14 hari terakhir",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: CHART_SIZE_PRESETS,
    configFields: ["period", "chartType"],
  },
  {
    id: "wh_stock_in_vs_out",
    appKey: "warehouse",
    title: "Stock In vs Stock Out",
    category: "Stock Movement",
    description: "Perbandingan volume barang masuk dan keluar",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: CHART_SIZE_PRESETS,
    configFields: ["period"],
  },
  {
    id: "wh_outbound_analytics",
    appKey: "warehouse",
    title: "Outbound Analytics",
    category: "Stock Movement",
    description: "Distribusi barang keluar berdasarkan kategori mutasi",
    defaultW: 6,
    defaultH: 3,
    minW: 4,
    minH: 3,
    defaultPreset: "medium",
    sizePresets: CHART_SIZE_PRESETS,
  },
  {
    id: "wh_inventory_turnover",
    appKey: "warehouse",
    title: "Inventory Turnover",
    category: "Analytics",
    description: "Rasio perputaran stok keluar 30 hari terhadap stok tersedia",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "wh_stock_distribution",
    appKey: "warehouse",
    title: "Stock Distribution",
    category: "Inventory",
    description: "Distribusi SKU Ready vs Low Stock vs Out of Stock",
    defaultW: 6,
    defaultH: 3,
    minW: 4,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: WIDE_KPI_SIZE_PRESETS,
  },
  {
    id: "wh_inventory_by_category",
    appKey: "warehouse",
    title: "Inventory by Category",
    category: "Inventory",
    description: "Sebaran jumlah unit stok per kategori produk",
    defaultW: 8,
    defaultH: 3,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: CHART_SIZE_PRESETS,
    configFields: ["category", "displayMode"],
  },
  {
    id: "wh_low_stock_list",
    appKey: "warehouse",
    title: "Low Stock",
    category: "Inventory",
    description: "Daftar SKU dengan stok di bawah batas minimum",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: LIST_SIZE_PRESETS,
  },
  {
    id: "wh_recent_activities",
    appKey: "warehouse",
    title: "Recent Activities",
    category: "Operational",
    description: "Mutasi stok terbaru di gudang",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: LIST_SIZE_PRESETS,
  },
  {
    id: "wh_top_moving",
    appKey: "warehouse",
    title: "Fast Moving Products",
    category: "Operational",
    description: "SKU dengan volume outbound tertinggi (30 hari)",
    defaultW: 8,
    defaultH: 3,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: LIST_SIZE_PRESETS,
  },
  {
    id: "wh_slow_moving",
    appKey: "warehouse",
    title: "Slow Moving Products",
    category: "Operational",
    description: "SKU dengan stok tinggi namun pergerakan lambat",
    defaultW: 8,
    defaultH: 3,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: LIST_SIZE_PRESETS,
  },
  {
    id: "wh_pending_ops",
    appKey: "warehouse",
    title: "Pending Adjustments",
    category: "Operational",
    description: "Pengajuan stock adjustment yang menunggu persetujuan",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: WIDE_KPI_SIZE_PRESETS,
  },
  {
    id: "wh_top_cmt_products",
    appKey: "warehouse",
    title: "Top Products at CMT",
    category: "Analitik",
    description: "Distribusi produk yang sedang dikerjakan di vendor CMT",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: CHART_SIZE_PRESETS,
  },
];

export const WAREHOUSE_DEFAULT_LAYOUT: WidgetInstance[] = [
  { instanceId: "wh-1", widgetId: "wh_total_inventory", x: 0, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "wh-2", widgetId: "wh_total_sku", x: 4, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "wh-3", widgetId: "wh_stock_in_today", x: 8, y: 0, w: 4, h: 2, sizePreset: "medium", config: { period: "today" } },
  { instanceId: "wh-4", widgetId: "wh_stock_out_today", x: 12, y: 0, w: 4, h: 2, sizePreset: "medium", config: { period: "today" } },
  { instanceId: "wh-5", widgetId: "wh_stock_in_vs_out", x: 0, y: 2, w: 8, h: 4, sizePreset: "large" },
  { instanceId: "wh-6", widgetId: "wh_low_stock_list", x: 8, y: 2, w: 8, h: 4, sizePreset: "large" },
  { instanceId: "wh-7", widgetId: "wh_recent_activities", x: 0, y: 6, w: 8, h: 4, sizePreset: "large" },
  { instanceId: "wh-8", widgetId: "wh_inventory_by_category", x: 8, y: 6, w: 8, h: 4, sizePreset: "large" },
];

export function WarehouseWidgetBoard({
  data,
  initialLayout,
  canViewTransactions,
}: {
  data: WarehouseWidgetData;
  initialLayout?: WidgetInstance[] | null;
  canViewTransactions: boolean;
}) {
  const { formatCurrency, formatNumber } = usePreferences();
  const categories = data.categoryBreakdown.map((c) => c.category);
  const dailyOutSeries = data.dailyMovement.map((d) => d.outQty);
  const dailyInSeries = data.dailyMovement.map((d) => d.inQty);
  const turnoverRatio =
    data.totalInventory > 0
      ? Number(((data.stockOut30d / data.totalInventory) * 100).toFixed(1))
      : 0;

  return (
    <DashboardWidgetBuilder
      appKey="warehouse"
      title="Warehouse Overview"
      definitions={WAREHOUSE_WIDGET_DEFINITIONS}
      defaultLayout={WAREHOUSE_DEFAULT_LAYOUT}
      initialLayout={initialLayout}
      categories={categories}
      renderWidget={(instance, def) => {
        const preset = resolveWidgetSizePreset(def, instance);
        const cfg = instance.config ?? {};

        switch (instance.widgetId) {
          case "wh_total_inventory": {
            const pct =
              data.activeSkuCount > 0
                ? Math.round((data.totalInventory / Math.max(1, data.activeSkuCount)) * 10) / 10
                : 0;
            const mainVal =
              cfg.displayMode === "percentage"
                ? `${pct} avg`
                : data.totalInventory.toLocaleString("id-ID");

            if (preset === "small") {
              return (
                <div className="flex flex-col justify-between h-full">
                  <span className="h-9 w-9 rounded-2xl bg-bento-yellow text-zinc-900 dark:text-amber-100 flex items-center justify-center">
                    <Boxes className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-2xl font-bold tracking-tight tabular-nums">{mainVal}</p>
                    <p className="text-[11px] text-muted-foreground truncate">Total Inventory</p>
                  </div>
                </div>
              );
            }

            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium">Total Inventory</span>
                  <span className="h-8 w-8 rounded-xl bg-bento-yellow text-zinc-900 dark:text-amber-100 flex items-center justify-center">
                    <Boxes className="h-4 w-4" />
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
                    {cfg.displayMode === "percentage" ? (
                      mainVal
                    ) : (
                      <AnimatedCountUp value={data.totalInventory} formatter={formatNumber} />
                    )}
                  </p>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-bento-yellow/70 text-zinc-900 dark:text-amber-200">
                    {data.activeSkuCount} SKU
                  </span>
                </div>
                {preset === "large" && dailyOutSeries.length >= 2 && (
                  <div className="pt-2 space-y-2">
                    <BentoBarChart
                      data={data.dailyMovement.slice(-7).map((d) => ({
                        label: d.date.slice(5),
                        value: d.inQty + d.outQty,
                      }))}
                      heightClass="h-28"
                    />
                    <div className="grid grid-cols-3 gap-2 text-[10px] text-center bg-muted/40 rounded-xl p-2">
                      <div>
                        <span className="text-muted-foreground block">Ready</span>
                        <strong className="text-emerald-600">{Math.max(0, data.activeSkuCount - data.outOfStockCount)}</strong>
                      </div>
                      <div>
                        <span className="text-muted-foreground block">Low Stock</span>
                        <strong className="text-amber-600">{data.lowStockCount}</strong>
                      </div>
                      <div>
                        <span className="text-muted-foreground block">Out</span>
                        <strong className="text-rose-600">{data.outOfStockCount}</strong>
                      </div>
                    </div>
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground">
                  {cfg.displayMode === "percentage"
                    ? "Rata-rata unit per SKU aktif"
                    : "Total unit tersedia di seluruh gudang"}
                </p>
              </div>
            );
          }

          case "wh_total_sku": {
            const readySkus = Math.max(0, data.activeSkuCount - data.outOfStockCount);
            if (preset === "small") {
              return (
                <div className="flex flex-col justify-between h-full">
                  <span className="h-9 w-9 rounded-2xl bg-zinc-900 text-amber-300 dark:bg-zinc-800 flex items-center justify-center">
                    <Layers className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-2xl font-bold tracking-tight tabular-nums">{data.activeSkuCount}</p>
                    <p className="text-[11px] text-muted-foreground truncate">SKU Aktif</p>
                  </div>
                </div>
              );
            }
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium">Total SKU Aktif</span>
                  <span className="h-8 w-8 rounded-xl bg-zinc-900 text-amber-300 dark:bg-zinc-800 flex items-center justify-center">
                    <Layers className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
                  {data.activeSkuCount}
                </p>
                {preset === "large" && (
                  <BentoSegmentedBar
                    segments={[
                      { label: "Ready", value: readySkus, colorClass: "bg-success" },
                      { label: "Low", value: data.lowStockCount, colorClass: "bg-warning" },
                      { label: "Out", value: data.outOfStockCount, colorClass: "bg-destructive" },
                    ]}
                  />
                )}
                <p className="text-[11px] text-muted-foreground">
                  {data.totalProductsCount} master produk aktif
                </p>
              </div>
            );
          }

          case "wh_total_products":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Total Products</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-yellow text-zinc-900 dark:text-amber-100 flex items-center justify-center">
                    <Package className="h-4 w-4" />
                  </span>
                </div>
                <div>
                  <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
                    {data.totalProductsCount}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {preset === "small" ? "Produk" : `${data.categoryBreakdown.length} kategori produk`}
                  </p>
                </div>
              </div>
            );

          case "wh_inventory_value":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium">Total Inventory Value</span>
                  <span className="h-8 w-8 rounded-xl bg-bento-mint text-emerald-800 dark:text-emerald-200 flex items-center justify-center">
                    <TrendingUp className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums">
                  {formatIDR(data.inventoryValue)}
                </p>
                {preset === "large" && (
                  <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                    <div className="rounded-xl bg-muted/50 px-3 py-2">
                      <span className="text-muted-foreground block">Total Unit</span>
                      <span className="font-semibold tabular-nums">
                        {data.totalInventory.toLocaleString("id-ID")} pcs
                      </span>
                    </div>
                    <div className="rounded-xl bg-muted/50 px-3 py-2">
                      <span className="text-muted-foreground block">Rata-rata / Unit</span>
                      <span className="font-semibold tabular-nums">
                        {data.totalInventory > 0
                          ? formatIDR(Math.round(data.inventoryValue / data.totalInventory))
                          : formatIDR(0)}
                      </span>
                    </div>
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground">
                  Valuasi batch cost historis
                </p>
              </div>
            );

          case "wh_stock_in_today": {
            const is30 = cfg.period === "30d" || cfg.period === "90d" || cfg.period === "all";
            const val = is30 ? data.stockIn30d : data.stockInToday;
            if (preset === "small") {
              return (
                <div className="flex flex-col justify-between h-full">
                  <span className="h-9 w-9 rounded-2xl bg-bento-mint text-emerald-800 dark:text-emerald-200 flex items-center justify-center">
                    <ArrowDownLeft className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-2xl font-bold tracking-tight tabular-nums text-success">
                      +{val.toLocaleString("id-ID")}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">Stock In</p>
                  </div>
                </div>
              );
            }
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium">
                    Stock In ({is30 ? "30 Hari" : "Hari Ini"})
                  </span>
                  <span className="h-8 w-8 rounded-xl bg-bento-mint text-emerald-800 dark:text-emerald-200 flex items-center justify-center">
                    <ArrowDownLeft className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-success">
                  +{val.toLocaleString("id-ID")}
                </p>
                {preset === "large" && dailyInSeries.length >= 2 && (
                  <BentoSparkline values={dailyInSeries} strokeColor="hsl(var(--success))" height={36} />
                )}
                <p className="text-[11px] text-muted-foreground">
                  30 hari terakhir: +{data.stockIn30d.toLocaleString("id-ID")} pcs
                </p>
              </div>
            );
          }

          case "wh_stock_out_today": {
            const is30 = cfg.period === "30d" || cfg.period === "90d" || cfg.period === "all";
            const val = is30 ? data.stockOut30d : data.stockOutToday;
            if (preset === "small") {
              return (
                <div className="flex flex-col justify-between h-full">
                  <span className="h-9 w-9 rounded-2xl bg-bento-coral text-rose-800 dark:text-rose-200 flex items-center justify-center">
                    <ArrowUpRight className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-2xl font-bold tracking-tight tabular-nums">
                      -{val.toLocaleString("id-ID")}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">Stock Out</p>
                  </div>
                </div>
              );
            }
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium">
                    Stock Out ({is30 ? "30 Hari" : "Hari Ini"})
                  </span>
                  <span className="h-8 w-8 rounded-xl bg-bento-coral text-rose-800 dark:text-rose-200 flex items-center justify-center">
                    <ArrowUpRight className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
                  -{val.toLocaleString("id-ID")}
                </p>
                {preset === "large" && dailyOutSeries.length >= 2 && (
                  <BentoSparkline values={dailyOutSeries} height={36} />
                )}
                <p className="text-[11px] text-muted-foreground">
                  30 hari terakhir: -{data.stockOut30d.toLocaleString("id-ID")} pcs
                </p>
              </div>
            );
          }

          case "wh_out_of_stock": {
            const pct =
              data.activeSkuCount > 0
                ? Math.round((data.outOfStockCount / data.activeSkuCount) * 100)
                : 0;
            const displayVal = cfg.displayMode === "percentage" ? `${pct}%` : data.outOfStockCount;
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Out of Stock</span>}
                  <span className="h-8 w-8 rounded-xl bg-destructive/15 text-destructive flex items-center justify-center">
                    <AlertTriangle className="h-4 w-4" />
                  </span>
                </div>
                <div>
                  <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-destructive">
                    {displayVal}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {preset === "small" ? "Stok Habis" : `${data.lowStockCount} SKU low stock`}
                  </p>
                </div>
              </div>
            );
          }

          case "wh_overstock": {
            const pct =
              data.activeSkuCount > 0
                ? Math.round((data.overstockCount / data.activeSkuCount) * 100)
                : 0;
            const displayVal = cfg.displayMode === "percentage" ? `${pct}%` : data.overstockCount;
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Overstock</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-yellow text-zinc-900 dark:text-amber-100 flex items-center justify-center">
                    <Boxes className="h-4 w-4" />
                  </span>
                </div>
                <div>
                  <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
                    {displayVal}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {preset === "small" ? "Overstock" : "SKU > 5× batas minimum"}
                  </p>
                </div>
              </div>
            );
          }

          case "wh_inventory_turnover":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Inventory Turnover</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-blue text-blue-900 dark:text-blue-200 flex items-center justify-center">
                    <RefreshCw className="h-4 w-4" />
                  </span>
                </div>
                <div>
                  <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
                    {turnoverRatio}%
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {preset === "small"
                      ? "Turnover 30h"
                      : `${data.stockOut30d.toLocaleString("id-ID")} keluar / 30 hari`}
                  </p>
                </div>
              </div>
            );

          case "wh_stock_movement":
            return (
              <div className="space-y-3 h-full flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-foreground">Stock Movement (14 Hari)</p>
                    <p className="text-[11px] text-muted-foreground">Volume mutasi harian</p>
                  </div>
                  <Badge variant="outline" className="text-[10px] tabular-nums">
                    {data.dailyMovement.length} hari
                  </Badge>
                </div>
                <BentoBarChart
                  data={data.dailyMovement.map((d) => ({
                    label: d.date.slice(5),
                    value: d.inQty + d.outQty,
                    hint: `In +${d.inQty} · Out -${d.outQty}`,
                  }))}
                  primaryLabel="Total Mutasi"
                  heightClass={preset === "medium" ? "h-28" : "h-36"}
                />
              </div>
            );

          case "wh_stock_in_vs_out":
            return (
              <div className="space-y-3 h-full flex flex-col justify-between">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-foreground">Stock In vs Stock Out</p>
                    <p className="text-[11px] text-muted-foreground">
                      30 hari: +{data.stockIn30d.toLocaleString("id-ID")} masuk · -{data.stockOut30d.toLocaleString("id-ID")} keluar
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[10px]">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-success" /> In
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-primary" /> Out
                    </span>
                  </div>
                </div>
                <BentoBarChart
                  data={data.dailyMovement.map((d) => ({
                    label: d.date.slice(5),
                    value: d.outQty,
                    secondaryValue: d.inQty,
                  }))}
                  primaryLabel="Stock Out"
                  secondaryLabel="Stock In"
                  secondaryColor="hsl(var(--success))"
                  heightClass={preset === "medium" ? "h-28" : "h-36"}
                />
              </div>
            );

          case "wh_outbound_analytics":
            return (
              <div className="space-y-3 h-full flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-foreground">Outbound Analytics</p>
                    <p className="text-[11px] text-muted-foreground">Komposisi barang keluar (30 hari)</p>
                  </div>
                  <span className="text-xs font-bold tabular-nums">
                    {data.stockOut30d.toLocaleString("id-ID")} pcs
                  </span>
                </div>
                <div className="space-y-2">
                  {data.outboundByCategory.slice(0, 5).map((item) => {
                    const pct =
                      data.stockOut30d > 0
                        ? Math.round((item.units / data.stockOut30d) * 100)
                        : 0;
                    return (
                      <div key={item.category} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium truncate">{item.category}</span>
                          <span className="tabular-nums text-muted-foreground">
                            {item.units.toLocaleString("id-ID")} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                  {data.outboundByCategory.length === 0 && (
                    <p className="text-xs text-muted-foreground">Belum ada data outbound.</p>
                  )}
                </div>
              </div>
            );

          case "wh_stock_distribution": {
            const ready = Math.max(
              0,
              data.activeSkuCount - data.lowStockCount
            );
            return (
              <div className="space-y-3 flex flex-col justify-between h-full">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-foreground">Stock Health Distribution</span>
                  <span className="text-muted-foreground tabular-nums">{data.activeSkuCount} SKU</span>
                </div>
                <BentoSegmentedBar
                  segments={[
                    { label: "Ready", value: ready, colorClass: "bg-success" },
                    { label: "Low Stock", value: data.lowStockCount, colorClass: "bg-warning" },
                    { label: "Out of Stock", value: data.outOfStockCount, colorClass: "bg-destructive" },
                  ]}
                />
              </div>
            );
          }

          case "wh_inventory_by_category": {
            const selectedCat = cfg.category && cfg.category !== "ALL" ? cfg.category : null;
            const list = selectedCat
              ? data.categoryBreakdown.filter((c) => c.category === selectedCat)
              : data.categoryBreakdown;
            return (
              <div className="space-y-3 h-full flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">Inventory by Category</p>
                  <span className="text-[11px] text-muted-foreground">
                    {list.length} kategori
                  </span>
                </div>
                <BentoBarChart
                  data={list.slice(0, 8).map((c) => ({
                    label: c.category,
                    value: c.units,
                  }))}
                  primaryLabel="Total Unit"
                  heightClass={preset === "medium" ? "h-28" : "h-36"}
                />
              </div>
            );
          }

          case "wh_low_stock_list":
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">
                    Low Stock Alert ({data.lowStockCount})
                  </p>
                  <Link href="/inventory" className="text-[11px] font-medium text-foreground underline underline-offset-4">
                    Lihat Stok
                  </Link>
                </div>
                <div className="space-y-2">
                  {data.lowStockItems.slice(0, preset === "medium" ? 4 : 6).map((item) => (
                    <div
                      key={item.sku}
                      className="flex items-center justify-between gap-2 text-xs rounded-xl bg-muted/40 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate">{item.product_name}</p>
                        <p className="text-[10px] text-muted-foreground font-mono">
                          {item.sku} · min {item.threshold}
                        </p>
                      </div>
                      <Badge variant={item.qty <= 0 ? "destructive" : "warning"}>
                        {item.qty} pcs
                      </Badge>
                    </div>
                  ))}
                  {data.lowStockItems.length === 0 && (
                    <p className="text-xs text-muted-foreground py-4 text-center">
                      Seluruh stok dalam kondisi aman.
                    </p>
                  )}
                </div>
              </div>
            );

          case "wh_recent_activities":
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">Recent Activities</p>
                  {canViewTransactions && (
                    <Link href="/transactions" className="text-[11px] font-medium text-foreground underline underline-offset-4">
                      Log Transaksi
                    </Link>
                  )}
                </div>
                <div className="space-y-2">
                  {data.recentMovements.slice(0, preset === "medium" ? 4 : 6).map((m, idx) => (
                    <div
                      key={`${m.sku}-${idx}`}
                      className="flex items-center justify-between gap-2 text-xs rounded-xl bg-muted/40 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-medium truncate">{m.sku}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {m.user_name} · {formatDateTime(m.created_at)}
                        </p>
                      </div>
                      <Badge variant={m.quantity_delta > 0 ? "success" : "secondary"}>
                        {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                      </Badge>
                    </div>
                  ))}
                  {data.recentMovements.length === 0 && (
                    <p className="text-xs text-muted-foreground py-4 text-center">
                      Belum ada aktivitas mutasi stok.
                    </p>
                  )}
                </div>
              </div>
            );

          case "wh_top_moving":
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">
                    Fast Moving Products (30 Hari)
                  </p>
                  <Activity className="h-3.5 w-3.5 text-muted-foreground" />
                </div>
                <div className="space-y-2">
                  {data.topMovingProducts.slice(0, preset === "medium" ? 3 : 5).map((p) => (
                    <div
                      key={p.sku}
                      className="flex items-center justify-between text-xs rounded-xl bg-muted/40 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate">{p.name}</p>
                        <p className="text-[10px] font-mono text-muted-foreground">{p.sku}</p>
                      </div>
                      <span className="font-semibold tabular-nums">
                        {p.outQty.toLocaleString("id-ID")} pcs
                      </span>
                    </div>
                  ))}
                  {data.topMovingProducts.length === 0 && (
                    <p className="text-xs text-muted-foreground">Belum ada data outbound.</p>
                  )}
                </div>
              </div>
            );

          case "wh_slow_moving":
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">Slow Moving Products</p>
                  <TrendingDown className="h-3.5 w-3.5 text-warning" />
                </div>
                <div className="space-y-2">
                  {data.slowMovingProducts.slice(0, preset === "medium" ? 3 : 5).map((p) => (
                    <div
                      key={p.sku}
                      className="flex items-center justify-between text-xs rounded-xl bg-muted/40 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate">{p.name}</p>
                        <p className="text-[10px] font-mono text-muted-foreground">{p.sku}</p>
                      </div>
                      <span className="text-muted-foreground tabular-nums">
                        {p.qty.toLocaleString("id-ID")} pcs diam
                      </span>
                    </div>
                  ))}
                  {data.slowMovingProducts.length === 0 && (
                    <p className="text-xs text-muted-foreground">Tidak ada stok mengendap.</p>
                  )}
                </div>
              </div>
            );

          case "wh_pending_ops":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <p className="text-xs font-semibold text-foreground">Pending Adjustments</p>
                <Link
                  href="/inventory/adjustments"
                  className="rounded-xl bg-muted/50 px-3 py-3 hover:bg-accent/60 transition-colors flex items-center justify-between"
                >
                  <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <SlidersHorizontal className="h-3.5 w-3.5" /> Stock Adjustment
                  </span>
                  <span className="text-lg font-bold tabular-nums">{data.pendingAdjustments}</span>
                </Link>
              </div>
            );

          case "wh_top_cmt_products": {
            const cmtRows = data.topCmtProducts ?? [];
            const totalOrders = cmtRows.reduce((s, r) => s + Number(r.orderCount ?? 1), 0);
            const totalOrdered = cmtRows.reduce((s, r) => s + Number(r.orderedQty ?? r.qty), 0);
            const totalReceived = cmtRows.reduce((s, r) => s + Number(r.receivedQty ?? 0), 0);
            const totalPending = cmtRows.reduce((s, r) => s + Number(r.remainingQty ?? r.qty), 0);
            return (
              <div className="space-y-3 h-full flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-foreground">Top Products di Vendor Jahit (CMT)</p>
                    <p className="text-[11px] text-muted-foreground">
                      {totalOrders} pesanan · Total {formatNumber(totalOrdered)} pcs · Diterima{" "}
                      <span className="text-emerald-600 font-semibold">{formatNumber(totalReceived)}</span> vs{" "}
                      <span className="text-amber-600 font-semibold">{formatNumber(totalPending)}</span> belum diterima
                    </p>
                  </div>
                  <Badge variant="outline" className="text-[10px] shrink-0">
                    Ratio Chart
                  </Badge>
                </div>
                {cmtRows.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-6 text-center">
                    Belum ada produk aktif di vendor CMT.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {totalOrdered > 0 && (
                      <BentoSegmentedBar
                        segments={[
                          { label: `Diterima Warehouse (${formatNumber(totalReceived)})`, value: totalReceived, colorClass: "bg-emerald-500" },
                          { label: `Belum Diterima / CMT (${formatNumber(totalPending)})`, value: totalPending, colorClass: "bg-amber-500" },
                        ]}
                      />
                    )}
                    <BentoDonutChart
                      segments={cmtRows.slice(0, 5).map((r) => ({
                        label: `${r.label} (${r.orderCount ?? 1} PO · ${formatNumber(r.receivedQty ?? 0)}/${formatNumber(r.orderedQty ?? r.qty)})`,
                        value: r.remainingQty ?? r.qty,
                      }))}
                      centerLabel="Di Vendor"
                    />
                  </div>
                )}
              </div>
            );
          }

          default:
            return null;
        }
      }}
    />
  );
}
