"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Calendar,
  Filter,
  RotateCcw,
  TrendingUp,
} from "lucide-react";

type Granularity = "daily" | "weekly" | "monthly";

interface AnalyticsSeriesPoint {
  key: string;
  label: string;
  stockIn: number;
  stockOut: number;
  adjustmentNet: number;
  net: number;
}

interface TopSkuItem {
  sku: string;
  productName: string;
  stockIn: number;
  stockOut: number;
  total: number;
}

interface AnalyticsResponse {
  totals: {
    stockIn: number;
    stockOut: number;
    adjustmentNet: number;
    net: number;
    totalMovements: number;
  };
  series: AnalyticsSeriesPoint[];
  topSkus: TopSkuItem[];
  stockHealth: {
    ready: number;
    low: number;
    out: number;
    totalActiveSkus: number;
  };
  categories: string[];
}

function toInputDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function DashboardAnalytics() {
  const today = useMemo(() => new Date(), []);
  const defaultStart = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return toInputDate(d);
  }, []);
  const defaultEnd = useMemo(() => toInputDate(today), [today]);

  const [granularity, setGranularity] = useState<Granularity>("daily");
  const [startDate, setStartDate] = useState(defaultStart);
  const [endDate, setEndDate] = useState(defaultEnd);
  const [movementType, setMovementType] = useState("ALL");
  const [category, setCategory] = useState("");
  const [skuQuery, setSkuQuery] = useState("");

  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        startDate,
        endDate,
        granularity,
        movementType,
      });
      if (category) params.set("category", category);
      if (skuQuery.trim()) params.set("sku", skuQuery.trim());

      const res = await fetch(`/api/dashboard/analytics?${params.toString()}`);
      if (res.ok) {
        const json = (await res.json()) as AnalyticsResponse;
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, granularity, movementType, category, skuQuery]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchAnalytics();
    }, 200);
    return () => clearTimeout(t);
  }, [fetchAnalytics]);

  function applyPreset(days: number | "month") {
    const end = new Date();
    let start = new Date();
    if (days === "month") {
      start = new Date(end.getFullYear(), end.getMonth(), 1);
    } else {
      start.setDate(end.getDate() - (days - 1));
    }
    setStartDate(toInputDate(start));
    setEndDate(toInputDate(end));
  }

  function handleReset() {
    setGranularity("daily");
    setStartDate(defaultStart);
    setEndDate(defaultEnd);
    setMovementType("ALL");
    setCategory("");
    setSkuQuery("");
  }

  const maxBarValue = useMemo(() => {
    if (!data || data.series.length === 0) return 10;
    let max = 0;
    for (const p of data.series) {
      if (p.stockIn > max) max = p.stockIn;
      if (p.stockOut > max) max = p.stockOut;
    }
    return Math.max(max, 1);
  }, [data]);

  const maxTopSkuTotal = useMemo(() => {
    if (!data || data.topSkus.length === 0) return 1;
    return Math.max(...data.topSkus.map((s) => s.total), 1);
  }, [data]);

  const visibleSeries = useMemo(() => {
    if (!data) return [];
    // If there are many daily buckets, keep chart readable
    if (data.series.length > 45) {
      return data.series.slice(-45);
    }
    return data.series;
  }, [data]);

  const health = data?.stockHealth ?? {
    ready: 0,
    low: 0,
    out: 0,
    totalActiveSkus: 0,
  };
  const readyPct =
    health.totalActiveSkus > 0
      ? Math.round((health.ready / health.totalActiveSkus) * 100)
      : 0;
  const lowPct =
    health.totalActiveSkus > 0
      ? Math.round((health.low / health.totalActiveSkus) * 100)
      : 0;
  const outPct =
    health.totalActiveSkus > 0
      ? Math.max(0, 100 - readyPct - lowPct)
      : 0;

  return (
    <div className="space-y-5">
      {/* Filter Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Filter Analitik &amp; Grafik
            </h2>
          </div>

          {/* Granularity: Daily / Weekly / Monthly */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
            {(
              [
                { key: "daily", label: "Daily" },
                { key: "weekly", label: "Weekly" },
                { key: "monthly", label: "Monthly" },
              ] as const
            ).map((g) => (
              <button
                key={g.key}
                type="button"
                onClick={() => setGranularity(g.key)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  granularity === g.key
                    ? "bg-slate-900 text-white dark:bg-indigo-600"
                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Dari Tanggal
            </label>
            <div className="relative">
              <input
                type="date"
                value={startDate}
                max={endDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Sampai Tanggal
            </label>
            <input
              type="date"
              value={endDate}
              min={startDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Tipe Pergerakan
            </label>
            <select
              value={movementType}
              onChange={(e) => setMovementType(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            >
              <option value="ALL">Semua Tipe</option>
              <option value="IN">Stock In (IN)</option>
              <option value="OUT">Stock Out (OUT)</option>
              <option value="ADJUSTMENT">Adjustment</option>
              <option value="FINISHING_IN">Finishing In</option>
              <option value="FINISHING_OUT">Finishing Out</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Kategori Produk
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            >
              <option value="">Semua Kategori</option>
              {(data?.categories ?? []).map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Filter SKU / Produk
            </label>
            <input
              type="text"
              placeholder="Cari SKU / nama..."
              value={skuQuery}
              onChange={(e) => setSkuQuery(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            />
          </div>

          <div className="flex items-end gap-1.5">
            <button
              type="button"
              onClick={handleReset}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>
        </div>

        {/* Quick Date Presets */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 mr-1">
            <Calendar className="h-3 w-3" />
            Preset:
          </span>
          {[
            { label: "7 Hari", val: 7 as const },
            { label: "30 Hari", val: 30 as const },
            { label: "90 Hari", val: 90 as const },
            { label: "Bulan Ini", val: "month" as const },
          ].map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => applyPreset(p.val)}
              className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Period Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-emerald-600">
            <span className="text-xs font-medium">Stock In (Periode)</span>
            <ArrowDownLeft className="h-4 w-4" />
          </div>
          <p className="text-xl font-semibold text-slate-900 dark:text-slate-100 mt-1.5">
            +{(data?.totals.stockIn ?? 0).toLocaleString("id-ID")} pcs
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-amber-600">
            <span className="text-xs font-medium">Stock Out (Periode)</span>
            <ArrowUpRight className="h-4 w-4" />
          </div>
          <p className="text-xl font-semibold text-slate-900 dark:text-slate-100 mt-1.5">
            -{(data?.totals.stockOut ?? 0).toLocaleString("id-ID")} pcs
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-indigo-600 dark:text-indigo-400">
            <span className="text-xs font-medium">Net Flow</span>
            <TrendingUp className="h-4 w-4" />
          </div>
          <p className="text-xl font-semibold text-slate-900 dark:text-slate-100 mt-1.5">
            {(data?.totals.net ?? 0) >= 0
              ? `+${(data?.totals.net ?? 0).toLocaleString("id-ID")}`
              : (data?.totals.net ?? 0).toLocaleString("id-ID")}{" "}
            pcs
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Total Transaksi</span>
            <Activity className="h-4 w-4" />
          </div>
          <p className="text-xl font-semibold text-slate-900 dark:text-slate-100 mt-1.5">
            {(data?.totals.totalMovements ?? 0).toLocaleString("id-ID")}
          </p>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Bar Chart: Stock In vs Stock Out */}
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-slate-600 dark:text-slate-300" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Grafik Pergerakan Stok ({granularity === "daily" ? "Harian" : granularity === "weekly" ? "Mingguan" : "Bulanan"})
              </h3>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                Stock In
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
                Stock Out
              </span>
            </div>
          </div>

          {loading ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-400">
              Memuat grafik...
            </div>
          ) : visibleSeries.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-400">
              Tidak ada data pergerakan pada periode ini.
            </div>
          ) : (
            <div className="relative h-64 flex flex-col justify-end">
              {/* Hover Tooltip */}
              {hoveredIdx !== null && visibleSeries[hoveredIdx] && (
                <div className="mb-2 flex items-center justify-between rounded-lg bg-slate-900 dark:bg-slate-800 text-white px-3 py-1.5 text-xs">
                  <span className="font-medium">
                    {visibleSeries[hoveredIdx].label}
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-emerald-400">
                      In: +{visibleSeries[hoveredIdx].stockIn.toLocaleString("id-ID")}
                    </span>
                    <span className="text-amber-400">
                      Out: -{visibleSeries[hoveredIdx].stockOut.toLocaleString("id-ID")}
                    </span>
                    <span className="text-slate-300">
                      Net:{" "}
                      {visibleSeries[hoveredIdx].net >= 0
                        ? `+${visibleSeries[hoveredIdx].net}`
                        : visibleSeries[hoveredIdx].net}
                    </span>
                  </div>
                </div>
              )}

              {/* Bars */}
              <div className="flex-1 flex items-end gap-1.5 border-b border-slate-200 dark:border-slate-700 pb-1 overflow-x-auto">
                {visibleSeries.map((point, idx) => {
                  const inH = Math.round((point.stockIn / maxBarValue) * 100);
                  const outH = Math.round((point.stockOut / maxBarValue) * 100);
                  return (
                    <div
                      key={point.key}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      className="flex-1 min-w-[14px] h-full flex flex-col justify-end items-center group cursor-pointer"
                    >
                      <div className="w-full flex items-end justify-center gap-0.5 h-44">
                        <div
                          style={{
                            height: `${point.stockIn > 0 ? Math.max(inH, 4) : 0}%`,
                          }}
                          className="w-1/2 max-w-[14px] bg-emerald-500/90 group-hover:bg-emerald-400 rounded-t transition-all"
                        />
                        <div
                          style={{
                            height: `${point.stockOut > 0 ? Math.max(outH, 4) : 0}%`,
                          }}
                          className="w-1/2 max-w-[14px] bg-amber-500/90 group-hover:bg-amber-400 rounded-t transition-all"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* X-axis labels (sampled so they don't overlap) */}
              <div className="flex items-center justify-between pt-2 text-[10px] text-slate-400">
                <span>{visibleSeries[0]?.label}</span>
                {visibleSeries.length > 2 && (
                  <span>
                    {visibleSeries[Math.floor(visibleSeries.length / 2)]?.label}
                  </span>
                )}
                <span>{visibleSeries[visibleSeries.length - 1]?.label}</span>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Top SKUs & Stock Health */}
        <div className="space-y-6">
          {/* Stock Health Composition */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Komposisi Status Stok ({health.totalActiveSkus} SKU)
            </h3>
            <div className="h-3 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
              {readyPct > 0 && (
                <div
                  style={{ width: `${readyPct}%` }}
                  className="bg-emerald-500 h-full"
                  title={`Ready: ${health.ready}`}
                />
              )}
              {lowPct > 0 && (
                <div
                  style={{ width: `${lowPct}%` }}
                  className="bg-amber-500 h-full"
                  title={`Low Stock: ${health.low}`}
                />
              )}
              {outPct > 0 && (
                <div
                  style={{ width: `${outPct}%` }}
                  className="bg-red-500 h-full"
                  title={`Habis: ${health.out}`}
                />
              )}
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <span className="inline-block h-2 w-2 rounded-full bg-emerald-500 mr-1" />
                <span className="text-slate-500">Ready:</span>{" "}
                <strong className="text-slate-900 dark:text-slate-100">
                  {health.ready}
                </strong>
              </div>
              <div>
                <span className="inline-block h-2 w-2 rounded-full bg-amber-500 mr-1" />
                <span className="text-slate-500">Low:</span>{" "}
                <strong className="text-slate-900 dark:text-slate-100">
                  {health.low}
                </strong>
              </div>
              <div>
                <span className="inline-block h-2 w-2 rounded-full bg-red-500 mr-1" />
                <span className="text-slate-500">Habis:</span>{" "}
                <strong className="text-slate-900 dark:text-slate-100">
                  {health.out}
                </strong>
              </div>
            </div>
          </div>

          {/* Top Active SKUs */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Top SKU Paling Aktif
            </h3>
            {!data || data.topSkus.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                Belum ada pergerakan SKU pada filter ini.
              </p>
            ) : (
              <div className="space-y-2.5">
                {data.topSkus.map((item) => {
                  const pct = Math.round((item.total / maxTopSkuTotal) * 100);
                  return (
                    <div key={item.sku} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {item.sku}
                        </span>
                        <span className="text-[11px] text-slate-500 shrink-0 ml-2">
                          <span className="text-emerald-600">+{item.stockIn}</span>
                          {" / "}
                          <span className="text-amber-600">-{item.stockOut}</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          style={{ width: `${Math.max(pct, 6)}%` }}
                          className="h-full rounded-full bg-indigo-500"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
