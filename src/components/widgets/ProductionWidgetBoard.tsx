"use client";

import { useMemo } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  DollarSign,
  Factory,
  Layers,
  PackageCheck,
  TrendingUp,
  Truck,
  Users,
} from "lucide-react";
import { DashboardWidgetBuilder } from "./DashboardWidgetBuilder";
import { BentoBarChart, BentoDonutChart, BentoSegmentedBar } from "./BentoCharts";
import {
  CHART_SIZE_PRESETS,
  KPI_SIZE_PRESETS,
  LIST_SIZE_PRESETS,
  resolveWidgetSizePreset,
  type WidgetDefinition,
  type WidgetInstance,
} from "@/lib/widgets/types";
import { formatDate, formatIDR } from "@/lib/core/format";

export interface ProductionWidgetBoardData {
  activeOrdersCount: number;
  totalFabricPurchased: number;
  fabricAvailable: number;
  fabricAtVendor: number;
  inSewingUnits: number;
  completedSewingUnits: number;
  receivedWarehouseUnits: number;
  unreturnedUnits: number;
  delayedOrdersCount: number;
  totalProductionCost: number;
  completionRate: number;
  periodTrend: Array<{ label: string; value: number; secondary?: number }>;
  vendorPerformance: Array<{
    id: string;
    name: string;
    totalJobs: number;
    inProgress: number;
    completed: number;
    unreturned: number;
  }>;
  recentEvents: Array<{
    id: string;
    po_number: string;
    event_label: string;
    quantity: number;
    created_at: string;
  }>;
  topCmtProducts?: Array<{
    label: string;
    orderCount: number;
    orderedQty: number;
    receivedQty: number;
    remainingQty: number;
  }>;
}

export const PRODUCTION_WIDGET_DEFINITIONS: WidgetDefinition[] = [
  {
    id: "prod_active_orders",
    appKey: "production",
    title: "Active Production Orders",
    category: "Produksi",
    description: "Total perintah produksi yang sedang berjalan",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
    configFields: ["period", "status"],
  },
  {
    id: "prod_fabric_available",
    appKey: "production",
    title: "Fabric Available",
    category: "Bahan Baku",
    description: "Total stok kain tersedia di gudang bahan baku",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "prod_fabric_vendor",
    appKey: "production",
    title: "Fabric at Vendor",
    category: "Bahan Baku",
    description: "Total kain yang sudah dikirim dan berada di vendor",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "prod_wip",
    appKey: "production",
    title: "Work in Progress",
    category: "Produksi",
    description: "Jumlah barang yang sedang dijahit vendor",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "prod_completed",
    appKey: "production",
    title: "Completed Production",
    category: "Produksi",
    description: "Barang selesai dijahit vs diterima Warehouse",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "prod_pending_receiving",
    appKey: "production",
    title: "Pending Warehouse Receiving",
    category: "Fulfillment",
    description: "Barang belum dikirim kembali / belum diterima Warehouse",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "prod_delayed",
    appKey: "production",
    title: "Delayed Production",
    category: "Monitoring",
    description: "Production Order yang melewati target tanggal selesai",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "prod_cost",
    appKey: "production",
    title: "Production Cost",
    category: "Keuangan",
    description: "Akumulasi biaya produksi aktual (kain, jahit, finishing)",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "prod_completion_rate",
    appKey: "production",
    title: "Production Completion Rate",
    category: "Analitik",
    description: "Persentase barang diterima Warehouse dibanding target",
    defaultW: 16,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "wide",
    sizePresets: CHART_SIZE_PRESETS,
    configFields: ["period", "chartType"],
  },
  {
    id: "prod_vendor_performance",
    appKey: "production",
    title: "Vendor Performance",
    category: "Vendor",
    description: "Performa pekerjaan, WIP, selesai & sisa per vendor",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: LIST_SIZE_PRESETS,
    configFields: ["limit"],
  },
  {
    id: "prod_timeline",
    appKey: "production",
    title: "Production Timeline",
    category: "Monitoring",
    description: "Riwayat aktivitas produksi terbaru",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: LIST_SIZE_PRESETS,
    configFields: ["limit"],
  },
  {
    id: "prod_top_cmt_products",
    appKey: "production",
    title: "Top Products di Vendor Jahit",
    category: "Analitik",
    description: "Pesanan aktif di CMT vs yang sudah diterima gudang + rasio visual",
    defaultW: 8,
    defaultH: 4,
    minW: 5,
    minH: 3,
    defaultPreset: "large",
    sizePresets: CHART_SIZE_PRESETS,
  },
];

export const DEFAULT_PRODUCTION_LAYOUT: WidgetInstance[] = [
  { instanceId: "p-1", widgetId: "prod_active_orders", x: 0, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "p-2", widgetId: "prod_fabric_available", x: 4, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "p-3", widgetId: "prod_fabric_vendor", x: 8, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "p-4", widgetId: "prod_wip", x: 12, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "p-5", widgetId: "prod_completed", x: 0, y: 2, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "p-6", widgetId: "prod_pending_receiving", x: 4, y: 2, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "p-7", widgetId: "prod_delayed", x: 8, y: 2, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "p-8", widgetId: "prod_cost", x: 12, y: 2, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "p-9", widgetId: "prod_completion_rate", x: 0, y: 4, w: 8, h: 4, sizePreset: "large" },
  { instanceId: "p-10", widgetId: "prod_top_cmt_products", x: 8, y: 4, w: 8, h: 4, sizePreset: "large" },
  { instanceId: "p-11", widgetId: "prod_vendor_performance", x: 0, y: 8, w: 8, h: 4, sizePreset: "large" },
  { instanceId: "p-12", widgetId: "prod_timeline", x: 8, y: 8, w: 8, h: 4, sizePreset: "large" },
];

export function ProductionWidgetBoard({
  data,
  initialLayout,
}: {
  data: ProductionWidgetBoardData;
  initialLayout?: WidgetInstance[] | null;
}) {
  const trendData = useMemo(
    () =>
      data.periodTrend.length > 0
        ? data.periodTrend
        : [{ label: "No Data", value: 0 }],
    [data.periodTrend]
  );

  return (
    <DashboardWidgetBuilder
      appKey="production"
      title="Production Control Board"
      definitions={PRODUCTION_WIDGET_DEFINITIONS}
      defaultLayout={DEFAULT_PRODUCTION_LAYOUT}
      initialLayout={initialLayout}
      renderWidget={(instance, def) => {
        const preset = resolveWidgetSizePreset(def, instance);
        const isSmall = preset === "small";

        const renderKpi = (
          icon: React.ReactNode,
          value: string | number,
          sub: string,
          tone = "text-foreground"
        ) => (
          <div className="h-full flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground truncate">{def.title}</span>
              <span className="h-8 w-8 rounded-xl bg-muted/70 flex items-center justify-center shrink-0">
                {icon}
              </span>
            </div>
            <div>
              <p className={`text-2xl font-bold tracking-tight tabular-nums ${tone}`}>{value}</p>
              {!isSmall && <p className="text-xs text-muted-foreground mt-0.5 truncate">{sub}</p>}
            </div>
          </div>
        );

        switch (instance.widgetId) {
          case "prod_active_orders":
            return renderKpi(
              <Factory className="h-4 w-4 text-rose-600" />,
              data.activeOrdersCount,
              `${data.completionRate.toFixed(1)}% completion rate`
            );
          case "prod_fabric_available":
            return renderKpi(
              <Layers className="h-4 w-4 text-emerald-600" />,
              data.fabricAvailable.toLocaleString("id-ID"),
              `Total dibeli: ${data.totalFabricPurchased.toLocaleString("id-ID")}`
            );
          case "prod_fabric_vendor":
            return renderKpi(
              <Truck className="h-4 w-4 text-amber-600" />,
              data.fabricAtVendor.toLocaleString("id-ID"),
              "Kain sedang berada di vendor"
            );
          case "prod_wip":
            return renderKpi(
              <Clock className="h-4 w-4 text-blue-600" />,
              `${data.inSewingUnits.toLocaleString("id-ID")} pcs`,
              "Sedang proses penjahitan"
            );
          case "prod_completed":
            return renderKpi(
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />,
              `${data.completedSewingUnits.toLocaleString("id-ID")} pcs`,
              `Diterima Gudang: ${data.receivedWarehouseUnits.toLocaleString("id-ID")} pcs`
            );
          case "prod_pending_receiving":
            return renderKpi(
              <PackageCheck className="h-4 w-4 text-amber-600" />,
              `${data.unreturnedUnits.toLocaleString("id-ID")} pcs`,
              "Belum diterima Warehouse"
            );
          case "prod_delayed":
            return renderKpi(
              <AlertTriangle className="h-4 w-4 text-rose-600" />,
              data.delayedOrdersCount,
              "Melewati target tanggal selesai",
              data.delayedOrdersCount > 0 ? "text-rose-600 dark:text-rose-400" : "text-foreground"
            );
          case "prod_cost":
            return renderKpi(
              <DollarSign className="h-4 w-4 text-emerald-600" />,
              formatIDR(data.totalProductionCost),
              "Total biaya produksi aktual"
            );
          case "prod_completion_rate": {
            return (
              <div className="h-full flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold">{def.title}</p>
                    <p className="text-xs text-muted-foreground">
                      Selesai jahit vs diterima Warehouse per periode
                    </p>
                  </div>
                  <TrendingUp className="h-4 w-4 text-muted-foreground" />
                </div>
                {preset === "wide" ? (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                    <div className="md:col-span-2">
                      <BentoBarChart
                        data={trendData.map((t) => ({ label: t.label, value: t.value }))}
                        heightClass="h-36"
                      />
                    </div>
                    <div className="space-y-2 text-xs p-3 rounded-xl bg-muted/40 border border-border/60">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Completion Rate</span>
                        <span className="font-semibold tabular-nums">{data.completionRate.toFixed(1)}%</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Sedang Dijahit (WIP)</span>
                        <span className="font-semibold tabular-nums">{data.inSewingUnits} pcs</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Selesai Dijahit</span>
                        <span className="font-semibold tabular-nums">{data.completedSewingUnits} pcs</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Diterima Warehouse</span>
                        <span className="font-semibold tabular-nums text-emerald-600">
                          {data.receivedWarehouseUnits} pcs
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <BentoBarChart
                    data={trendData.map((t) => ({ label: t.label, value: t.value }))}
                    heightClass="h-36"
                  />
                )}
              </div>
            );
          }
          case "prod_vendor_performance": {
            const limit = instance.config?.limit ?? 6;
            const rows = data.vendorPerformance.slice(0, limit);
            return (
              <div className="h-full flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-semibold">{def.title}</span>
                  </div>
                  <Link href="/production/vendors" className="text-xs text-primary hover:underline">
                    Detail Vendor
                  </Link>
                </div>
                <div className="space-y-2 overflow-y-auto pr-1">
                  {rows.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-4 text-center">Belum ada data vendor</p>
                  ) : (
                    rows.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-muted/40 border border-border/50"
                      >
                        <div>
                          <p className="font-semibold text-foreground">{v.name}</p>
                          <p className="text-muted-foreground">{v.totalJobs} PO · WIP {v.inProgress} pcs</p>
                        </div>
                        <div className="text-right tabular-nums">
                          <p className="font-semibold text-emerald-600">{v.completed} selesai</p>
                          <p className="text-muted-foreground">{v.unreturned} blm kembali</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          }
          case "prod_timeline": {
            const limit = instance.config?.limit ?? 6;
            const events = data.recentEvents.slice(0, limit);
            return (
              <div className="h-full flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ClipboardList className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-semibold">{def.title}</span>
                  </div>
                  <Link href="/production/tracking" className="text-xs text-primary hover:underline">
                    Semua Tracking
                  </Link>
                </div>
                <div className="space-y-2 overflow-y-auto pr-1">
                  {events.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-4 text-center">Belum ada aktivitas produksi</p>
                  ) : (
                    events.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-start justify-between gap-2 text-xs p-2.5 rounded-xl bg-muted/40 border border-border/50"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground truncate">{ev.po_number}</p>
                          <p className="text-muted-foreground truncate">{ev.event_label}</p>
                        </div>
                        <span className="text-[11px] text-muted-foreground shrink-0 tabular-nums">
                          {formatDate(ev.created_at)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          }
          case "prod_top_cmt_products": {
            const cmtRows = data.topCmtProducts ?? [];
            const totalOrders = cmtRows.reduce((s, r) => s + r.orderCount, 0);
            const totalOrdered = cmtRows.reduce((s, r) => s + r.orderedQty, 0);
            const totalReceived = cmtRows.reduce((s, r) => s + r.receivedQty, 0);
            const totalPending = cmtRows.reduce((s, r) => s + r.remainingQty, 0);
            return (
              <div className="space-y-3 h-full flex flex-col justify-between">
                <div>
                  <p className="text-xs font-semibold text-foreground">{def.title}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {totalOrders} pesanan · Total {totalOrdered.toLocaleString("id-ID")} pcs · Diterima{" "}
                    <span className="text-emerald-600 font-semibold">{totalReceived.toLocaleString("id-ID")}</span> vs{" "}
                    <span className="text-amber-600 font-semibold">{totalPending.toLocaleString("id-ID")}</span> belum diterima
                  </p>
                </div>
                {cmtRows.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-6 text-center">Belum ada produk aktif di CMT.</p>
                ) : (
                  <div className="space-y-3">
                    {totalOrdered > 0 && (
                      <BentoSegmentedBar
                        segments={[
                          { label: `Diterima Warehouse (${totalReceived.toLocaleString("id-ID")})`, value: totalReceived, colorClass: "bg-emerald-500" },
                          { label: `Belum Diterima (${totalPending.toLocaleString("id-ID")})`, value: totalPending, colorClass: "bg-amber-500" },
                        ]}
                      />
                    )}
                    <BentoDonutChart
                      segments={cmtRows.slice(0, 5).map((r) => ({
                        label: `${r.label} (${r.orderCount} PO · ${r.receivedQty}/${r.orderedQty})`,
                        value: r.remainingQty,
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
