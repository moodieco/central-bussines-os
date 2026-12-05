"use client";

import Link from "next/link";
import {
  Clock,
  GitCompareArrows,
  PackageCheck,
  Receipt,
  RotateCcw,
  ShoppingBag,
  TrendingUp,
  Users,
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
import { formatDate, formatIDR } from "@/lib/core/format";
import {
  CHART_SIZE_PRESETS,
  KPI_SIZE_PRESETS,
  LIST_SIZE_PRESETS,
  resolveWidgetSizePreset,
  WIDE_KPI_SIZE_PRESETS,
  type WidgetDefinition,
  type WidgetInstance,
} from "@/lib/widgets/types";

export interface SalesWidgetBoardData {
  totalRevenue: number;
  totalOrders: number;
  unitsSold: number;
  avgOrderValue: number;
  returnedCount: number;
  returnedUnits: number;
  outstandingAmount: number;
  salesOutboundUnits: number;
  uniqueCustomers: number;
  channelBreakdown: Array<{ channel: string; orders: number; revenue: number }>;
  topCustomers: Array<{ name: string; orders: number; revenue: number }>;
  pendingOrders: Array<{
    id: string;
    orderNo: string;
    customerName: string;
    amount: number;
    paymentStatus: string;
    date: string;
  }>;
  recentSales: Array<{
    id: string;
    orderNo: string;
    customerName: string;
    amount: number;
    paymentStatus: string;
    date: string;
  }>;
  topProducts: Array<{ name: string; sku: string; units: number; revenue: number }>;
  trendEntries: Array<{ date: string; revenue: number; units: number }>;
}

export const SALES_WIDGET_DEFINITIONS: WidgetDefinition[] = [
  {
    id: "sls_total_revenue",
    appKey: "sales",
    title: "Total Revenue",
    category: "Sales KPI",
    description: "Total nilai penjualan terkonfirmasi",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "sls_total_orders",
    appKey: "sales",
    title: "Total Orders",
    category: "Sales KPI",
    description: "Jumlah transaksi penjualan terkonfirmasi",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "sls_units_sold",
    appKey: "sales",
    title: "Units Sold",
    category: "Sales KPI",
    description: "Total unit produk terjual",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "sls_aov",
    appKey: "sales",
    title: "Average Order Value",
    category: "Sales KPI",
    description: "Rata-rata nilai per transaksi order",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "sls_returns",
    appKey: "sales",
    title: "Sales Returns",
    category: "Operations",
    description: "Jumlah retur & unit yang dikembalikan",
    defaultW: 2,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "small",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "sls_outstanding",
    appKey: "sales",
    title: "Outstanding Payments",
    category: "Finance Integration",
    description: "Nilai order belum lunas (Unpaid / Partial)",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "sls_vs_outbound",
    appKey: "sales",
    title: "Sales vs Warehouse Outbound",
    category: "Reconciliation",
    description: "Perbandingan unit terjual vs outbound penjualan di gudang",
    defaultW: 8,
    defaultH: 2,
    minW: 4,
    minH: 2,
    defaultPreset: "large",
    sizePresets: WIDE_KPI_SIZE_PRESETS,
  },
  {
    id: "sls_performance",
    appKey: "sales",
    title: "Sales Performance",
    category: "Analytics",
    description: "Performa penjualan per channel (Live, Direct, Marketplace)",
    defaultW: 6,
    defaultH: 3,
    minW: 6,
    minH: 3,
    defaultPreset: "medium",
    sizePresets: CHART_SIZE_PRESETS,
  },
  {
    id: "sls_top_products",
    appKey: "sales",
    title: "Top Products",
    category: "Analytics",
    description: "Produk terlaris berdasarkan unit terjual",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: LIST_SIZE_PRESETS,
  },
  {
    id: "sls_trend",
    appKey: "sales",
    title: "Revenue Trend",
    category: "Analytics",
    description: "Tren penjualan harian berdasarkan tanggal order",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: CHART_SIZE_PRESETS,
  },
  {
    id: "sls_recent_sales",
    appKey: "sales",
    title: "Recent Sales",
    category: "Operations",
    description: "Transaksi penjualan terkonfirmasi terbaru",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: LIST_SIZE_PRESETS,
  },
  {
    id: "sls_pending_orders",
    appKey: "sales",
    title: "Pending Orders",
    category: "Operations",
    description: "Order yang masih menunggu pelunasan pembayaran",
    defaultW: 6,
    defaultH: 3,
    minW: 6,
    minH: 3,
    defaultPreset: "medium",
    sizePresets: LIST_SIZE_PRESETS,
  },
  {
    id: "sls_customer_overview",
    appKey: "sales",
    title: "Customer Overview",
    category: "Analytics",
    description: "Pelanggan unik & kontribusi revenue teratas",
    defaultW: 6,
    defaultH: 3,
    minW: 4,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: LIST_SIZE_PRESETS,
  },
];

export const SALES_DEFAULT_LAYOUT: WidgetInstance[] = [
  { instanceId: "sls-1", widgetId: "sls_total_revenue", x: 0, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "sls-2", widgetId: "sls_total_orders", x: 4, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "sls-3", widgetId: "sls_units_sold", x: 8, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "sls-4", widgetId: "sls_aov", x: 12, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "sls-5", widgetId: "sls_trend", x: 0, y: 2, w: 8, h: 4, sizePreset: "large" },
  { instanceId: "sls-6", widgetId: "sls_top_products", x: 8, y: 2, w: 8, h: 4, sizePreset: "large" },
  { instanceId: "sls-7", widgetId: "sls_recent_sales", x: 0, y: 6, w: 8, h: 4, sizePreset: "large" },
  { instanceId: "sls-8", widgetId: "sls_vs_outbound", x: 8, y: 6, w: 8, h: 2, sizePreset: "large" },
];

export function SalesWidgetBoard({
  data,
  initialLayout,
}: {
  data: SalesWidgetBoardData;
  initialLayout?: WidgetInstance[] | null;
}) {
  const { formatCurrency, formatNumber, t } = usePreferences();
  const revTrendSeries = [...data.trendEntries].reverse().map((t) => t.revenue);
  const unitTrendSeries = [...data.trendEntries].reverse().map((t) => t.units);

  return (
    <DashboardWidgetBuilder
      appKey="sales"
      title="Sales Overview"
      definitions={SALES_WIDGET_DEFINITIONS}
      defaultLayout={SALES_DEFAULT_LAYOUT}
      initialLayout={initialLayout}
      renderWidget={(instance, def) => {
        const preset = resolveWidgetSizePreset(def, instance);

        switch (instance.widgetId) {
          case "sls_total_revenue":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Total Revenue</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-coral text-rose-900 dark:text-rose-200 flex items-center justify-center">
                    <TrendingUp className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums text-primary">
                  <AnimatedCountUp value={data.totalRevenue} formatter={formatCurrency} />
                </p>
                {preset === "large" && revTrendSeries.length >= 2 && (
                  <BentoSparkline values={revTrendSeries} height={36} />
                )}
                {preset !== "small" && (
                  <p className="text-[11px] text-muted-foreground">
                    Penjualan terkonfirmasi
                  </p>
                )}
              </div>
            );

          case "sls_total_orders":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Total Orders</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-yellow text-zinc-900 dark:text-amber-200 flex items-center justify-center">
                    <ShoppingBag className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
                  <AnimatedCountUp value={data.totalOrders} formatter={formatNumber} />
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {preset === "small" ? "Order" : `${data.uniqueCustomers} pelanggan unik`}
                </p>
              </div>
            );

          case "sls_units_sold":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Units Sold</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-mint text-emerald-900 dark:text-emerald-200 flex items-center justify-center">
                    <PackageCheck className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
                  <AnimatedCountUp value={data.unitsSold} formatter={formatNumber} />
                </p>
                {preset === "large" && unitTrendSeries.length >= 2 && (
                  <BentoSparkline values={unitTrendSeries} strokeColor="hsl(var(--success))" height={36} />
                )}
                <p className="text-[11px] text-muted-foreground">Total pcs terjual</p>
              </div>
            );

          case "sls_aov":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Average Order Value</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-coral text-rose-900 dark:text-rose-200 flex items-center justify-center">
                    <Receipt className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums">
                  {formatIDR(Math.round(data.avgOrderValue))}
                </p>
                <p className="text-[11px] text-muted-foreground">Rata-rata per order</p>
              </div>
            );

          case "sls_returns":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Sales Returns</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-yellow text-zinc-900 dark:text-amber-200 flex items-center justify-center">
                    <RotateCcw className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
                  {data.returnedCount}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {data.returnedUnits} unit diretur
                </p>
              </div>
            );

          case "sls_outstanding":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Outstanding Payments</span>}
                  <span className="h-8 w-8 rounded-xl bg-warning/15 text-warning flex items-center justify-center">
                    <Receipt className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums text-warning">
                  {formatIDR(data.outstandingAmount)}
                </p>
                <p className="text-[11px] text-muted-foreground">Order unpaid / partial</p>
              </div>
            );

          case "sls_vs_outbound": {
            const diff = data.unitsSold - data.salesOutboundUnits;
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium">Sales vs Warehouse Outbound</span>
                  <span className="h-8 w-8 rounded-xl bg-bento-coral text-rose-900 dark:text-rose-200 flex items-center justify-center">
                    <GitCompareArrows className="h-4 w-4" />
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-xl bg-muted/40 px-3 py-2">
                    <span className="text-[10px] text-muted-foreground block">Terjual</span>
                    <span className="font-bold tabular-nums">{data.unitsSold} pcs</span>
                  </div>
                  <div className="rounded-xl bg-muted/40 px-3 py-2">
                    <span className="text-[10px] text-muted-foreground block">Outbound</span>
                    <span className="font-bold tabular-nums">{data.salesOutboundUnits} pcs</span>
                  </div>
                  <div className="rounded-xl bg-muted/40 px-3 py-2">
                    <span className="text-[10px] text-muted-foreground block">Selisih</span>
                    <span
                      className={`font-bold tabular-nums ${
                        diff === 0 ? "text-success" : "text-warning"
                      }`}
                    >
                      {diff} pcs
                    </span>
                  </div>
                </div>
              </div>
            );
          }

          case "sls_performance":
            return (
              <div className="space-y-3 h-full flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">Sales Performance by Channel</p>
                  <Badge variant="outline">{data.totalOrders} order</Badge>
                </div>
                <BentoBarChart
                  data={data.channelBreakdown.map((c) => ({
                    label: c.channel,
                    value: c.revenue,
                    hint: `${c.orders} order`,
                  }))}
                  primaryLabel="Revenue"
                  formatValue={(v) => formatIDR(v)}
                  heightClass={preset === "medium" ? "h-28" : "h-36"}
                />
                {data.channelBreakdown.length > 0 && (
                  <BentoSegmentedBar
                    segments={data.channelBreakdown.slice(0, 4).map((c, idx) => ({
                      label: c.channel,
                      value: c.orders,
                      colorClass:
                        idx === 0
                          ? "bg-primary"
                          : idx === 1
                            ? "bg-warning"
                            : idx === 2
                              ? "bg-info"
                              : "bg-success",
                    }))}
                  />
                )}
              </div>
            );

          case "sls_top_products":
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">Top Products</p>
                  <Link href="/sales/analytics" className="text-[11px] font-medium text-primary hover:underline">
                    Analitik Lengkap
                  </Link>
                </div>
                <div className="space-y-2">
                  {data.topProducts.slice(0, preset === "medium" ? 4 : 6).map((p) => (
                    <div
                      key={p.sku}
                      className="flex items-center justify-between gap-2 text-xs rounded-xl bg-muted/40 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate">{p.name}</p>
                        <p className="text-[10px] font-mono text-muted-foreground">{p.sku}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-semibold tabular-nums">{p.units} pcs</p>
                        <p className="text-[10px] text-muted-foreground tabular-nums">
                          {formatIDR(p.revenue)}
                        </p>
                      </div>
                    </div>
                  ))}
                  {data.topProducts.length === 0 && (
                    <p className="text-xs text-muted-foreground py-4 text-center">
                      Belum ada data penjualan.
                    </p>
                  )}
                </div>
              </div>
            );

          case "sls_trend": {
            const ordered = [...data.trendEntries].reverse();
            return (
              <div className="space-y-3 h-full flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-foreground">Revenue Trend (14 Hari)</p>
                    <p className="text-[11px] text-muted-foreground">Pendapatan harian terkonfirmasi</p>
                  </div>
                  <Badge variant="outline">{ordered.length} hari</Badge>
                </div>
                <BentoBarChart
                  data={ordered.map((t) => ({
                    label: formatDate(t.date).slice(0, 5),
                    value: t.revenue,
                    hint: `${t.units} pcs`,
                  }))}
                  primaryLabel="Revenue"
                  formatValue={(v) => formatIDR(v)}
                  heightClass={preset === "medium" ? "h-28" : "h-36"}
                />
              </div>
            );
          }

          case "sls_recent_sales":
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">Recent Sales</p>
                  <Link href="/sales/transactions" className="text-[11px] font-medium text-primary hover:underline">
                    Semua Order
                  </Link>
                </div>
                <div className="space-y-2">
                  {data.recentSales.slice(0, preset === "medium" ? 4 : 6).map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 text-xs rounded-xl bg-muted/40 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate">{s.customerName}</p>
                        <p className="text-[10px] font-mono text-muted-foreground">
                          {s.orderNo} · {formatDate(s.date)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-semibold tabular-nums">{formatIDR(s.amount)}</p>
                        <span className="text-[10px] text-muted-foreground">{s.paymentStatus}</span>
                      </div>
                    </div>
                  ))}
                  {data.recentSales.length === 0 && (
                    <p className="text-xs text-muted-foreground py-4 text-center">
                      Belum ada transaksi penjualan.
                    </p>
                  )}
                </div>
              </div>
            );

          case "sls_pending_orders":
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">
                    Pending Orders ({data.pendingOrders.length})
                  </p>
                  <Clock className="h-3.5 w-3.5 text-warning" />
                </div>
                <div className="space-y-2">
                  {data.pendingOrders.slice(0, preset === "medium" ? 3 : 6).map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 text-xs rounded-xl bg-muted/40 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate">{s.customerName}</p>
                        <p className="text-[10px] font-mono text-muted-foreground">{s.orderNo}</p>
                      </div>
                      <Badge variant="warning">{formatIDR(s.amount)}</Badge>
                    </div>
                  ))}
                  {data.pendingOrders.length === 0 && (
                    <p className="text-xs text-muted-foreground py-4 text-center">
                      Seluruh order sudah lunas.
                    </p>
                  )}
                </div>
              </div>
            );

          case "sls_customer_overview":
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">Customer Overview</p>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                    <Users className="h-3.5 w-3.5" /> {data.uniqueCustomers} unik
                  </span>
                </div>
                <div className="space-y-2">
                  {data.topCustomers.slice(0, preset === "medium" ? 3 : 5).map((c) => (
                    <div
                      key={c.name}
                      className="flex items-center justify-between gap-2 text-xs rounded-xl bg-muted/40 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate">{c.name}</p>
                        <p className="text-[10px] text-muted-foreground">{c.orders} order</p>
                      </div>
                      <span className="font-semibold tabular-nums">{formatIDR(c.revenue)}</span>
                    </div>
                  ))}
                  {data.topCustomers.length === 0 && (
                    <p className="text-xs text-muted-foreground py-4 text-center">
                      Belum ada data pelanggan.
                    </p>
                  )}
                </div>
              </div>
            );

          default:
            return null;
        }
      }}
    />
  );
}
