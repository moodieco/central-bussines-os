"use client";

import Link from "next/link";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Boxes,
  Landmark,
  Layers,
  Receipt,
  TrendingUp,
  Users,
  Wallet,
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

export interface FinanceWidgetBoardData {
  cashPosition: number;
  bankBalance: number;
  cashOnlyBalance: number;
  revenue: number;
  expenses: number;
  netProfit: number;
  receivables: number;
  payables: number;
  overdueCount: number;
  inventoryValue: number;
  inventoryUnits: number;
  activeBatches: number;
  payrollPaid: number;
  payrollUnpaid: number;
  trendEntries: Array<{ month: string; inAmt: number; outAmt: number }>;
  expenseBreakdown: Array<{ category: string; amount: number }>;
  recentTransactions: Array<{
    id: string;
    type: string;
    description: string;
    amount: number;
    date: string;
  }>;
}

export const FINANCE_WIDGET_DEFINITIONS: WidgetDefinition[] = [
  {
    id: "fin_total_cash",
    appKey: "finance",
    title: "Total Cash",
    category: "Cash & Banking",
    description: "Saldo khusus akun kas tunai aktif",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "fin_cash_position",
    appKey: "finance",
    title: "Total Cash & Bank",
    category: "Cash & Banking",
    description: "Total saldo seluruh akun kas dan bank aktif",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: WIDE_KPI_SIZE_PRESETS,
  },
  {
    id: "fin_bank_balance",
    appKey: "finance",
    title: "Total Bank Balance",
    category: "Cash & Banking",
    description: "Saldo khusus rekening bank",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "fin_revenue",
    appKey: "finance",
    title: "Revenue",
    category: "Profit & Loss",
    description: "Total pendapatan terverifikasi",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "fin_expenses",
    appKey: "finance",
    title: "Expenses",
    category: "Profit & Loss",
    description: "Total beban & pengeluaran terverifikasi",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "fin_net_profit",
    appKey: "finance",
    title: "Net Profit",
    category: "Profit & Loss",
    description: "Laba bersih akrual (Revenue - Expenses)",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "fin_receivables",
    appKey: "finance",
    title: "Accounts Receivable",
    category: "AR & AP",
    description: "Total piutang usaha belum tertagih",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "fin_payables",
    appKey: "finance",
    title: "Accounts Payable",
    category: "AR & AP",
    description: "Total hutang supplier belum terbayar",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "fin_inventory_value",
    appKey: "finance",
    title: "Inventory Asset Value",
    category: "Valuation",
    description: "Nilai aset persediaan berdasarkan FIFO/batch cost historis",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: WIDE_KPI_SIZE_PRESETS,
  },
  {
    id: "fin_cashflow_trend",
    appKey: "finance",
    title: "Cash Flow",
    category: "Analytics",
    description: "Perbandingan arus kas masuk vs keluar per bulan",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: CHART_SIZE_PRESETS,
    configFields: ["period"],
  },
  {
    id: "fin_revenue_trend",
    appKey: "finance",
    title: "Revenue Trend",
    category: "Analytics",
    description: "Tren pendapatan bulanan terverifikasi",
    defaultW: 6,
    defaultH: 3,
    minW: 6,
    minH: 3,
    defaultPreset: "medium",
    sizePresets: CHART_SIZE_PRESETS,
  },
  {
    id: "fin_expense_breakdown",
    appKey: "finance",
    title: "Expense Breakdown",
    category: "Analytics",
    description: "Komposisi pengeluaran berdasarkan kategori transaksi",
    defaultW: 6,
    defaultH: 3,
    minW: 6,
    minH: 3,
    defaultPreset: "medium",
    sizePresets: CHART_SIZE_PRESETS,
  },
  {
    id: "fin_profit_trend",
    appKey: "finance",
    title: "Profit Trend",
    category: "Analytics",
    description: "Tren laba bersih bulanan (Masuk - Keluar)",
    defaultW: 6,
    defaultH: 3,
    minW: 6,
    minH: 3,
    defaultPreset: "medium",
    sizePresets: CHART_SIZE_PRESETS,
  },
  {
    id: "fin_hpp_overview",
    appKey: "finance",
    title: "HPP Overview",
    category: "Valuation",
    description: "Ringkasan nilai batch persediaan & rata-rata unit cost",
    defaultW: 4,
    defaultH: 2,
    minW: 4,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: WIDE_KPI_SIZE_PRESETS,
  },
  {
    id: "fin_overdue",
    appKey: "finance",
    title: "Pending Payments",
    category: "AR & AP",
    description: "Tagihan AR/AP melewati jatuh tempo",
    defaultW: 2,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "small",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "fin_payroll_summary",
    appKey: "finance",
    title: "Payroll Summary",
    category: "Payroll",
    description: "Ringkasan gaji terbayar vs belum dibayar",
    defaultW: 8,
    defaultH: 2,
    minW: 4,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: WIDE_KPI_SIZE_PRESETS,
  },
  {
    id: "fin_recent_transactions",
    appKey: "finance",
    title: "Recent Transactions",
    category: "Operations",
    description: "Transaksi keuangan terverifikasi terbaru",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: LIST_SIZE_PRESETS,
  },
];

export const FINANCE_DEFAULT_LAYOUT: WidgetInstance[] = [
  { instanceId: "fin-1", widgetId: "fin_cash_position", x: 0, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "fin-2", widgetId: "fin_revenue", x: 4, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "fin-3", widgetId: "fin_expenses", x: 8, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "fin-4", widgetId: "fin_net_profit", x: 12, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "fin-5", widgetId: "fin_cashflow_trend", x: 0, y: 2, w: 8, h: 4, sizePreset: "large" },
  { instanceId: "fin-6", widgetId: "fin_recent_transactions", x: 8, y: 2, w: 8, h: 4, sizePreset: "large" },
  { instanceId: "fin-7", widgetId: "fin_receivables", x: 0, y: 6, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "fin-8", widgetId: "fin_payables", x: 4, y: 6, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "fin-9", widgetId: "fin_payroll_summary", x: 8, y: 6, w: 8, h: 2, sizePreset: "large" },
];

export function FinanceWidgetBoard({
  data,
  initialLayout,
}: {
  data: FinanceWidgetBoardData;
  initialLayout?: WidgetInstance[] | null;
}) {
  const { formatCurrency, t } = usePreferences();
  const revSeries = data.trendEntries.map((t) => t.inAmt);
  const expSeries = data.trendEntries.map((t) => t.outAmt);
  const profitSeries = data.trendEntries.map((t) => t.inAmt - t.outAmt);

  return (
    <DashboardWidgetBuilder
      appKey="finance"
      title="Finance Overview"
      definitions={FINANCE_WIDGET_DEFINITIONS}
      defaultLayout={FINANCE_DEFAULT_LAYOUT}
      initialLayout={initialLayout}
      renderWidget={(instance, def) => {
        const preset = resolveWidgetSizePreset(def, instance);

        switch (instance.widgetId) {
          case "fin_total_cash":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Total Cash</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-mint text-emerald-900 dark:text-emerald-200 flex items-center justify-center">
                    <Banknote className="h-4 w-4" />
                  </span>
                </div>
                <div>
                  <p className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums">
                    <AnimatedCountUp value={data.cashOnlyBalance} formatter={formatCurrency} />
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {preset === "small" ? "Kas Tunai" : "Saldo akun kas non-bank"}
                  </p>
                </div>
              </div>
            );

          case "fin_cash_position":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium">Total Cash &amp; Bank</span>
                  <span className="h-8 w-8 rounded-xl bg-bento-mint text-emerald-900 dark:text-emerald-200 flex items-center justify-center">
                    <Wallet className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums">
                  <AnimatedCountUp value={data.cashPosition} formatter={formatCurrency} />
                </p>
                {preset === "large" && (
                  <BentoSegmentedBar
                    segments={[
                      { label: "Bank", value: data.bankBalance, colorClass: "bg-primary" },
                      { label: "Kas", value: data.cashOnlyBalance, colorClass: "bg-info" },
                    ]}
                  />
                )}
                <p className="text-[11px] text-muted-foreground">
                  Bank {formatIDR(data.bankBalance)} · Kas {formatIDR(data.cashOnlyBalance)}
                </p>
              </div>
            );

          case "fin_bank_balance":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Total Bank Balance</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-mint text-emerald-900 dark:text-emerald-200 flex items-center justify-center">
                    <Landmark className="h-4 w-4" />
                  </span>
                </div>
                <div>
                  <p className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums">
                    {formatIDR(data.bankBalance)}
                  </p>
                  <p className="text-[11px] text-muted-foreground">Rekening bank aktif</p>
                </div>
              </div>
            );

          case "fin_revenue":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Revenue (Approved)</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-mint text-emerald-900 dark:text-emerald-200 flex items-center justify-center">
                    <ArrowDownLeft className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums text-success">
                  <AnimatedCountUp value={data.revenue} formatter={formatCurrency} />
                </p>
                {preset === "large" && revSeries.length >= 2 && (
                  <BentoSparkline values={revSeries} strokeColor="hsl(var(--success))" height={36} />
                )}
                {preset !== "small" && (
                  <p className="text-[11px] text-muted-foreground">Total pendapatan terverifikasi</p>
                )}
              </div>
            );

          case "fin_expenses":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Expenses (Approved)</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-coral text-rose-900 dark:text-rose-200 flex items-center justify-center">
                    <ArrowUpRight className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums text-destructive">
                  {formatIDR(data.expenses)}
                </p>
                {preset === "large" && expSeries.length >= 2 && (
                  <BentoSparkline values={expSeries} strokeColor="hsl(var(--destructive))" height={36} />
                )}
                {preset !== "small" && (
                  <p className="text-[11px] text-muted-foreground">Beban &amp; pembayaran supplier</p>
                )}
              </div>
            );

          case "fin_net_profit":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Net Profit</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-mint text-emerald-900 dark:text-emerald-200 flex items-center justify-center">
                    <TrendingUp className="h-4 w-4" />
                  </span>
                </div>
                <p
                  className={`text-xl sm:text-2xl font-bold tracking-tight tabular-nums ${
                    data.netProfit >= 0 ? "text-success" : "text-destructive"
                  }`}
                >
                  {formatIDR(data.netProfit)}
                </p>
                {preset === "large" && profitSeries.length >= 2 && (
                  <BentoSparkline values={profitSeries} height={36} />
                )}
                {preset !== "small" && (
                  <p className="text-[11px] text-muted-foreground">Akrual: Revenue - Expenses</p>
                )}
              </div>
            );

          case "fin_receivables":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Accounts Receivable</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-blue text-blue-900 dark:text-blue-200 flex items-center justify-center">
                    <Receipt className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums">
                  {formatIDR(data.receivables)}
                </p>
                <p className="text-[11px] text-muted-foreground">Piutang usaha belum lunas</p>
              </div>
            );

          case "fin_payables":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Accounts Payable</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-yellow text-zinc-900 dark:text-amber-200 flex items-center justify-center">
                    <Receipt className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums">
                  {formatIDR(data.payables)}
                </p>
                <p className="text-[11px] text-muted-foreground">Hutang supplier belum dibayar</p>
              </div>
            );

          case "fin_overdue":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Pending Payments</span>}
                  <span className="h-8 w-8 rounded-xl bg-destructive/15 text-destructive flex items-center justify-center">
                    <AlertCircle className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-destructive">
                  {data.overdueCount}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {preset === "small" ? "Jatuh tempo" : "Tagihan AR/AP lewat jatuh tempo"}
                </p>
              </div>
            );

          case "fin_inventory_value":
          case "fin_hpp_overview": {
            const avgUnitCost =
              data.inventoryUnits > 0
                ? Math.round(data.inventoryValue / data.inventoryUnits)
                : 0;
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium">
                    {instance.widgetId === "fin_hpp_overview"
                      ? "HPP & Valuation Overview"
                      : "Inventory Asset Value"}
                  </span>
                  <span className="h-8 w-8 rounded-xl bg-bento-mint text-emerald-900 dark:text-emerald-200 flex items-center justify-center">
                    {instance.widgetId === "fin_hpp_overview" ? (
                      <Layers className="h-4 w-4" />
                    ) : (
                      <Boxes className="h-4 w-4" />
                    )}
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums">
                  {formatIDR(data.inventoryValue)}
                </p>
                {preset === "large" && (
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-xl bg-muted/50 px-3 py-1.5">
                      <span className="text-muted-foreground block">Batch Aktif</span>
                      <span className="font-semibold tabular-nums">{data.activeBatches} batch</span>
                    </div>
                    <div className="rounded-xl bg-muted/50 px-3 py-1.5">
                      <span className="text-muted-foreground block">Avg Unit Cost</span>
                      <span className="font-semibold tabular-nums">{formatIDR(avgUnitCost)}</span>
                    </div>
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground">
                  {data.inventoryUnits.toLocaleString("id-ID")} unit stok aktif (FIFO)
                </p>
              </div>
            );
          }

          case "fin_payroll_summary":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium">Payroll Summary</span>
                  <span className="h-8 w-8 rounded-xl bg-bento-mint text-emerald-900 dark:text-emerald-200 flex items-center justify-center">
                    <Users className="h-4 w-4" />
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="rounded-xl bg-muted/40 px-3 py-2">
                    <span className="text-[11px] text-muted-foreground block">Sudah Dibayar</span>
                    <span className="text-sm font-bold text-success tabular-nums">
                      {formatIDR(data.payrollPaid)}
                    </span>
                  </div>
                  <div className="rounded-xl bg-muted/40 px-3 py-2">
                    <span className="text-[11px] text-muted-foreground block">Belum Dibayar</span>
                    <span className="text-sm font-bold text-warning tabular-nums">
                      {formatIDR(data.payrollUnpaid)}
                    </span>
                  </div>
                </div>
              </div>
            );

          case "fin_cashflow_trend":
            return (
              <div className="space-y-3 h-full flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-foreground">
                      Cash Flow Trend (6 Bulan)
                    </p>
                    <p className="text-[11px] text-muted-foreground">Arus kas masuk vs keluar</p>
                  </div>
                  <div className="flex items-center gap-2 text-[10px]">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-primary" /> Masuk
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-destructive" /> Keluar
                    </span>
                  </div>
                </div>
                <BentoBarChart
                  data={data.trendEntries.map((t) => ({
                    label: t.month.slice(2),
                    value: t.inAmt,
                    secondaryValue: t.outAmt,
                  }))}
                  primaryLabel="Masuk"
                  secondaryLabel="Keluar"
                  secondaryColor="hsl(var(--destructive) / 0.7)"
                  formatValue={(v) => formatIDR(v)}
                  heightClass={preset === "medium" ? "h-28" : "h-36"}
                />
              </div>
            );

          case "fin_revenue_trend":
            return (
              <div className="space-y-3 h-full flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">Revenue Trend</p>
                  <Badge variant="success">{formatIDR(data.revenue)}</Badge>
                </div>
                <BentoBarChart
                  data={data.trendEntries.map((t) => ({
                    label: t.month.slice(2),
                    value: t.inAmt,
                  }))}
                  primaryLabel="Revenue"
                  formatValue={(v) => formatIDR(v)}
                  heightClass={preset === "medium" ? "h-28" : "h-36"}
                />
              </div>
            );

          case "fin_profit_trend":
            return (
              <div className="space-y-3 h-full flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">Profit Trend</p>
                  <Badge variant={data.netProfit >= 0 ? "success" : "destructive"}>
                    {formatIDR(data.netProfit)}
                  </Badge>
                </div>
                <BentoBarChart
                  data={data.trendEntries.map((t) => ({
                    label: t.month.slice(2),
                    value: Math.max(0, t.inAmt - t.outAmt),
                    hint: `Net: ${formatIDR(t.inAmt - t.outAmt)}`,
                  }))}
                  primaryLabel="Net Profit"
                  formatValue={(v) => formatIDR(v)}
                  heightClass={preset === "medium" ? "h-28" : "h-36"}
                />
              </div>
            );

          case "fin_expense_breakdown": {
            const totalExp = data.expenseBreakdown.reduce((s, e) => s + e.amount, 0);
            return (
              <div className="space-y-3 h-full flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">Expense Breakdown</p>
                  <span className="text-xs font-bold tabular-nums text-destructive">
                    {formatIDR(totalExp)}
                  </span>
                </div>
                <BentoDonutChart
                  segments={data.expenseBreakdown.slice(0, 5).map((item) => ({
                    label: item.category,
                    value: item.amount,
                  }))}
                  centerLabel={t("finance.expenses")}
                  formatValue={formatCurrency}
                />
              </div>
            );
          }

          case "fin_recent_transactions":
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">Recent Transactions</p>
                  <Link href="/finance/transactions" className="text-[11px] font-medium text-primary hover:underline">
                    Semua Transaksi
                  </Link>
                </div>
                <div className="space-y-2">
                  {data.recentTransactions.slice(0, preset === "medium" ? 4 : 6).map((tx) => {
                    const isIncome = tx.type === "income" || tx.type === "customer_receipt";
                    return (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between gap-2 text-xs rounded-xl bg-muted/40 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="font-medium truncate">{tx.description}</p>
                          <p className="text-[10px] text-muted-foreground">
                            {tx.type} · {formatDate(tx.date)}
                          </p>
                        </div>
                        <span
                          className={`font-semibold tabular-nums shrink-0 ${
                            isIncome ? "text-success" : "text-destructive"
                          }`}
                        >
                          {isIncome ? "+" : "-"}
                          {formatIDR(tx.amount)}
                        </span>
                      </div>
                    );
                  })}
                  {data.recentTransactions.length === 0 && (
                    <p className="text-xs text-muted-foreground py-4 text-center">
                      Belum ada transaksi terverifikasi.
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
