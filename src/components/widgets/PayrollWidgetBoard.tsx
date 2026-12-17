"use client";

import { Award, CalendarClock, Clock, DollarSign, Users, Wallet } from "lucide-react";
import { DashboardWidgetBuilder } from "@/components/widgets/DashboardWidgetBuilder";
import { BentoBarChart } from "@/components/widgets/BentoCharts";
import { AnimatedCountUp } from "@/components/motion/MotionPrimitives";
import { Badge } from "@/components/ui/badge";
import { formatIDR } from "@/lib/core/format";
import {
  CHART_SIZE_PRESETS,
  KPI_SIZE_PRESETS,
  LIST_SIZE_PRESETS,
  resolveWidgetSizePreset,
  type WidgetDefinition,
  type WidgetInstance,
} from "@/lib/widgets/types";

export interface PayrollWidgetBoardData {
  activeEmployeesCount: number;
  sessionsCount: number;
  totalOvertimeMinutes: number;
  totalNetPayAllPeriods: number;
  totalPaidAllPeriods: number;
  periods: Array<{
    id: string;
    period_code: string;
    period_label: string;
    status: string;
    total_net: number;
    total_paid: number;
  }>;
  topPerformers: Array<{
    name: string;
    unitsSold: number;
    sessions: number;
    overtimeMinutes: number;
  }>;
  netPayByEmployee: Array<{
    label: string;
    value: number;
  }>;
}

export const PAYROLL_WIDGET_DEFINITIONS: WidgetDefinition[] = [
  {
    id: "pay_active_employees",
    appKey: "payroll",
    title: "Karyawan Aktif",
    category: "Overview",
    description: "Jumlah karyawan aktif dari Employee Master Central Control",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "pay_total_sessions",
    appKey: "payroll",
    title: "Sesi Kerja Tercatat",
    category: "Performa",
    description: "Total sesi kerja & host live dalam periode aktif",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "pay_total_overtime",
    appKey: "payroll",
    title: "Total Overtime",
    category: "Overtime",
    description: "Akumulasi menit lembur karyawan",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "pay_total_net",
    appKey: "payroll",
    title: "Total Net Payroll",
    category: "Pembayaran",
    description: "Total nilai gaji bersih & status dibayar",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "pay_net_chart",
    appKey: "payroll",
    title: "Distribusi Net Pay per Karyawan",
    category: "Analitik",
    description: "Perbandingan take-home pay karyawan pada periode terbaru",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: CHART_SIZE_PRESETS,
    configFields: ["limit"],
    defaultConfig: { limit: 8 },
  },
  {
    id: "pay_top_performers",
    appKey: "payroll",
    title: "Performa Sesi Tertinggi",
    category: "Performa",
    description: "Ringkasan capaian unit & sesi kerja karyawan",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: LIST_SIZE_PRESETS,
    configFields: ["limit"],
    defaultConfig: { limit: 5 },
  },
];

export const PAYROLL_DEFAULT_LAYOUT: WidgetInstance[] = [
  { instanceId: "pay-1", widgetId: "pay_active_employees", x: 0, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "pay-2", widgetId: "pay_total_sessions", x: 4, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "pay-3", widgetId: "pay_total_overtime", x: 8, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "pay-4", widgetId: "pay_total_net", x: 12, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "pay-5", widgetId: "pay_net_chart", x: 0, y: 2, w: 8, h: 4, sizePreset: "large" },
  { instanceId: "pay-6", widgetId: "pay_top_performers", x: 8, y: 2, w: 8, h: 4, sizePreset: "large" },
];

export function PayrollWidgetBoard({
  data,
  initialLayout,
}: {
  data: PayrollWidgetBoardData;
  initialLayout?: WidgetInstance[] | null;
}) {
  return (
    <DashboardWidgetBuilder
      appKey="payroll"
      title="Payroll Dashboard"
      definitions={PAYROLL_WIDGET_DEFINITIONS}
      defaultLayout={PAYROLL_DEFAULT_LAYOUT}
      initialLayout={initialLayout}
      renderWidget={(instance, def) => {
        const preset = resolveWidgetSizePreset(def, instance);
        const limit = instance.config?.limit ?? 6;

        switch (instance.widgetId) {
          case "pay_active_employees":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Karyawan Aktif</span>}
                  <span className="h-8 w-8 rounded-xl bg-sky-100 text-sky-900 flex items-center justify-center">
                    <Users className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-2xl sm:text-3xl font-bold tabular-nums">
                  <AnimatedCountUp value={data.activeEmployeesCount} formatter={(n) => n.toLocaleString("id-ID")} />
                </p>
                {preset !== "small" && (
                  <p className="text-[11px] text-muted-foreground">
                    Sumber tunggal: Employee Master Central Control
                  </p>
                )}
              </div>
            );

          case "pay_total_sessions":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Sesi Kerja</span>}
                  <span className="h-8 w-8 rounded-xl bg-emerald-100 text-emerald-900 flex items-center justify-center">
                    <CalendarClock className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-2xl sm:text-3xl font-bold tabular-nums">
                  <AnimatedCountUp value={data.sessionsCount} formatter={(n) => n.toLocaleString("id-ID")} />
                </p>
                {preset !== "small" && (
                  <p className="text-[11px] text-muted-foreground">
                    Periode berjalan ({data.periods.length} periode tersimpan)
                  </p>
                )}
              </div>
            );

          case "pay_total_overtime":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Total Overtime</span>}
                  <span className="h-8 w-8 rounded-xl bg-amber-100 text-amber-900 flex items-center justify-center">
                    <Clock className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-2xl sm:text-3xl font-bold tabular-nums">
                  {data.totalOvertimeMinutes.toLocaleString("id-ID")} mnt
                </p>
                {preset !== "small" && (
                  <p className="text-[11px] text-muted-foreground">
                    ~{(data.totalOvertimeMinutes / 60).toFixed(1)} jam terakumulasi
                  </p>
                )}
              </div>
            );

          case "pay_total_net":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Total Net Payroll</span>}
                  <span className="h-8 w-8 rounded-xl bg-violet-100 text-violet-900 flex items-center justify-center">
                    <Wallet className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-bold tabular-nums">
                  {formatIDR(data.totalNetPayAllPeriods)}
                </p>
                {preset !== "small" && (
                  <p className="text-[11px] text-muted-foreground">
                    Sudah dibayar: {formatIDR(data.totalPaidAllPeriods)}
                  </p>
                )}
              </div>
            );

          case "pay_net_chart":
            return (
              <div className="flex flex-col justify-between h-full gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold flex items-center gap-1.5">
                    <DollarSign className="h-4 w-4 text-emerald-600" />
                    Net Pay per Karyawan
                  </span>
                  <Badge variant="outline">Top {limit}</Badge>
                </div>
                {data.netPayByEmployee.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-8 text-center">
                    Belum ada kalkulasi payroll periode terbaru.
                  </p>
                ) : (
                  <BentoBarChart
                    data={data.netPayByEmployee.slice(0, limit).map((x) => ({
                      label: x.label,
                      value: x.value,
                    }))}
                    heightClass={preset === "wide" ? "h-48" : "h-40"}
                  />
                )}
              </div>
            );

          case "pay_top_performers":
            return (
              <div className="flex flex-col justify-between h-full gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold flex items-center gap-1.5">
                    <Award className="h-4 w-4 text-amber-600" />
                    Performa Sesi Tertinggi
                  </span>
                  <Badge variant="outline">Actual</Badge>
                </div>
                {data.topPerformers.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-8 text-center">
                    Belum ada data sesi kerja karyawan.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {data.topPerformers.slice(0, limit).map((p, idx) => (
                      <div key={p.name} className="flex items-center justify-between text-xs p-2 rounded-lg bg-muted/30">
                        <span className="font-medium">
                          {idx + 1}. {p.name}{" "}
                          <span className="text-muted-foreground">({p.sessions} sesi)</span>
                        </span>
                        <span className="font-bold tabular-nums">
                          {p.unitsSold.toLocaleString("id-ID")} unit
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );

          default:
            return null;
        }
      }}
    />
  );
}
