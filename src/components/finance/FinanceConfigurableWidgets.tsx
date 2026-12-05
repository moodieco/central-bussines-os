"use client";

import { useEffect, useState } from "react";
import { BarChart3, Check, SlidersHorizontal, X } from "lucide-react";
import { formatIDR } from "@/lib/core/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export type FinanceWidgetId =
  | "cashflow_trend"
  | "profit_margin"
  | "ar_ap_aging"
  | "payroll_summary"
  | "inventory_valuation";

const AVAILABLE_WIDGETS: Array<{
  id: FinanceWidgetId;
  label: string;
  description: string;
}> = [
  {
    id: "cashflow_trend",
    label: "Arus Kas Bulanan",
    description: "Inflow vs Outflow per bulan",
  },
  {
    id: "profit_margin",
    label: "Revenue vs Expenses & Profit",
    description: "Komposisi pendapatan, beban, dan laba bersih",
  },
  {
    id: "ar_ap_aging",
    label: "Receivables vs Payables",
    description: "Perbandingan piutang dan hutang berjalan",
  },
  {
    id: "payroll_summary",
    label: "Payroll Liability & Paid",
    description: "Status pembayaran gaji dan kewajiban payroll",
  },
  {
    id: "inventory_valuation",
    label: "Inventory Valuation",
    description: "Nilai aset persediaan & unit tersisa di gudang",
  },
];

const STORAGE_KEY = "cbos-finance-widgets";

export interface FinanceWidgetsData {
  trendEntries: Array<{ month: string; inAmt: number; outAmt: number }>;
  revenue: number;
  expenses: number;
  netProfit: number;
  receivables: number;
  payables: number;
  payrollPaid: number;
  payrollUnpaid: number;
  inventoryValue: number;
  inventoryUnits: number;
}

export function FinanceConfigurableWidgets({
  initialWidgets,
  data,
}: {
  initialWidgets: FinanceWidgetId[];
  data: FinanceWidgetsData;
}) {
  const [widgets, setWidgets] = useState<FinanceWidgetId[]>(initialWidgets);
  const [configuring, setConfiguring] = useState(false);
  const [monthsLimit, setMonthsLimit] = useState<3 | 6 | 12>(6);
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && initialWidgets.length === 0) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setWidgets(parsed);
      }
    } catch {
      // ignore storage errors
    }
  }, [initialWidgets.length]);

  async function toggleWidget(id: FinanceWidgetId) {
    const next = widgets.includes(id)
      ? widgets.filter((w) => w !== id)
      : [...widgets, id];
    setWidgets(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    await fetch("/api/finance/widgets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ widgets: next }),
    }).catch(() => null);
  }

  const visibleTrends = data.trendEntries.slice(-monthsLimit);
  const maxTrend = Math.max(
    1,
    ...visibleTrends.flatMap((t) => [t.inAmt, t.outAmt])
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold text-foreground">
            Analytics &amp; Configurable Widgets
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={monthsLimit}
            onChange={(e) => setMonthsLimit(Number(e.target.value) as 3 | 6 | 12)}
            className="rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs"
          >
            <option value={3}>3 Bulan Terakhir</option>
            <option value={6}>6 Bulan Terakhir</option>
            <option value={12}>12 Bulan Terakhir</option>
          </select>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setConfiguring((v) => !v)}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Atur Widget ({widgets.length})
          </Button>
        </div>
      </div>

      {configuring && (
        <Card className="p-4">
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs font-semibold text-foreground">
              Pilih Grafik &amp; Widget Finance yang Ditampilkan
            </p>
            <button type="button" onClick={() => setConfiguring(false)}>
              <X className="h-4 w-4 text-muted-foreground" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {AVAILABLE_WIDGETS.map((w) => {
              const active = widgets.includes(w.id);
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => toggleWidget(w.id)}
                  className={`flex items-start justify-between gap-2 p-3 rounded-lg border text-left text-xs transition-colors ${
                    active
                      ? "border-primary/40 bg-primary/5 text-foreground"
                      : "border-border bg-card text-muted-foreground hover:bg-muted/50"
                  }`}
                >
                  <div>
                    <p className="font-semibold text-foreground">{w.label}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {w.description}
                    </p>
                  </div>
                  {active && <Check className="h-4 w-4 text-primary shrink-0" />}
                </button>
              );
            })}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {widgets.includes("cashflow_trend") && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Arus Kas Bulanan (Inflow vs Outflow)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {visibleTrends.length === 0 ? (
                <p className="text-xs text-muted-foreground py-8 text-center">
                  Belum ada transaksi approved untuk grafik arus kas.
                </p>
              ) : (
                visibleTrends.map((v) => (
                  <div
                    key={v.month}
                    onMouseEnter={() => setHoveredMonth(v.month)}
                    onMouseLeave={() => setHoveredMonth(null)}
                    className="space-y-1 relative"
                  >
                    <div className="flex justify-between text-xs tabular-nums">
                      <span className="font-medium text-foreground">{v.month}</span>
                      <span className="text-muted-foreground">
                        In {formatIDR(v.inAmt)} · Out {formatIDR(v.outAmt)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="h-2.5 bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full"
                          style={{ width: `${Math.round((v.inAmt / maxTrend) * 100)}%` }}
                        />
                      </div>
                      <div className="h-2.5 bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-rose-500 rounded-full"
                          style={{ width: `${Math.round((v.outAmt / maxTrend) * 100)}%` }}
                        />
                      </div>
                    </div>
                    {hoveredMonth === v.month && (
                      <div className="text-[11px] text-primary font-medium tabular-nums">
                        Net Arus Kas {v.month}: {formatIDR(v.inAmt - v.outAmt)}
                      </div>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        )}

        {widgets.includes("profit_margin") && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Revenue vs Expenses &amp; Net Profit</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {(() => {
                const maxVal = Math.max(1, data.revenue, data.expenses);
                return (
                  <div className="space-y-3 text-xs tabular-nums">
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-muted-foreground">Revenue (Approved)</span>
                        <span className="font-semibold text-emerald-600">{formatIDR(data.revenue)}</span>
                      </div>
                      <div className="h-2.5 bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full"
                          style={{ width: `${Math.round((data.revenue / maxVal) * 100)}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-muted-foreground">Expenses (Approved)</span>
                        <span className="font-semibold text-rose-600">{formatIDR(data.expenses)}</span>
                      </div>
                      <div className="h-2.5 bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-rose-500 rounded-full"
                          style={{ width: `${Math.round((data.expenses / maxVal) * 100)}%` }}
                        />
                      </div>
                    </div>
                    <div className="pt-2 border-t border-border/70 flex justify-between">
                      <span className="font-medium text-foreground">Net Profit</span>
                      <span
                        className={`font-semibold ${
                          data.netProfit >= 0 ? "text-emerald-600" : "text-destructive"
                        }`}
                      >
                        {formatIDR(data.netProfit)}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </CardContent>
          </Card>
        )}

        {widgets.includes("ar_ap_aging") && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Receivables vs Payables</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs tabular-nums">
              {(() => {
                const maxVal = Math.max(1, data.receivables, data.payables);
                return (
                  <>
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-muted-foreground">Piutang Usaha (AR)</span>
                        <span className="font-semibold text-foreground">{formatIDR(data.receivables)}</span>
                      </div>
                      <div className="h-2.5 bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-500 rounded-full"
                          style={{ width: `${Math.round((data.receivables / maxVal) * 100)}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-muted-foreground">Hutang Usaha (AP)</span>
                        <span className="font-semibold text-foreground">{formatIDR(data.payables)}</span>
                      </div>
                      <div className="h-2.5 bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-amber-500 rounded-full"
                          style={{ width: `${Math.round((data.payables / maxVal) * 100)}%` }}
                        />
                      </div>
                    </div>
                  </>
                );
              })()}
            </CardContent>
          </Card>
        )}

        {widgets.includes("payroll_summary") && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Payroll Liability &amp; Pembayaran</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs tabular-nums">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Gaji Belum Dibayar (Liability)</span>
                <span className="font-semibold text-amber-600">{formatIDR(data.payrollUnpaid)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Gaji Sudah Dibayar</span>
                <span className="font-semibold text-emerald-600">{formatIDR(data.payrollPaid)}</span>
              </div>
            </CardContent>
          </Card>
        )}

        {widgets.includes("inventory_valuation") && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Inventory Asset Valuation</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs tabular-nums">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Total Nilai Aset Persediaan</span>
                <span className="font-semibold text-primary">{formatIDR(data.inventoryValue)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Total Unit Tersisa di Batch</span>
                <span className="font-semibold text-foreground">
                  {data.inventoryUnits.toLocaleString("id-ID")} pcs
                </span>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
