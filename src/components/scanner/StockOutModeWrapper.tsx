"use client";

import { useState } from "react";
import { ClipboardEdit, QrCode } from "lucide-react";
import type { CachedSkuInfo } from "@/lib/scanner/scan-engine";
import { QuickOutboundScanner } from "./QuickOutboundScanner";
import { ManualStockOutForm } from "./ManualStockOutForm";

interface OutboundSession {
  id: string;
  session_code: string;
  destination: string | null;
  status: "active" | "completed" | "exception";
  total_scanned: number;
  started_at: string;
}

export function StockOutModeWrapper({
  skuCatalog: initialCatalog,
  initialActiveSession,
}: {
  skuCatalog: CachedSkuInfo[];
  initialActiveSession: OutboundSession | null;
}) {
  const [catalog, setCatalog] = useState<CachedSkuInfo[]>(initialCatalog);
  const [mode, setMode] = useState<"manual" | "scanner">(
    initialActiveSession ? "scanner" : "manual"
  );

  function handleStockUpdated(updates: { sku: string; stock_after: number }[]) {
    const map = new Map(updates.map((u) => [u.sku.toUpperCase(), u.stock_after]));
    setCatalog((prev) =>
      prev.map((item) => {
        const nextQty = map.get(item.sku.toUpperCase());
        return nextQty !== undefined ? { ...item, available_qty: nextQty } : item;
      })
    );
  }

  return (
    <div className="space-y-5">
      {/* Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Stock Out — Barang Keluar
          </h1>
          <p className="text-sm text-slate-500">
            Pilih input manual per produk &amp; SKU atau scan QR kamera cepat
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700 self-start">
          <button
            type="button"
            onClick={() => setMode("manual")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              mode === "manual"
                ? "bg-slate-900 text-white dark:bg-indigo-600 shadow-sm"
                : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <ClipboardEdit className="h-3.5 w-3.5" />
            Input Manual
          </button>
          <button
            type="button"
            onClick={() => setMode("scanner")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              mode === "scanner"
                ? "bg-slate-900 text-white dark:bg-indigo-600 shadow-sm"
                : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <QrCode className="h-3.5 w-3.5" />
            Scan QR Kamera
          </button>
        </div>
      </div>

      {mode === "manual" ? (
        <ManualStockOutForm
          skuCatalog={catalog}
          onStockUpdated={handleStockUpdated}
        />
      ) : (
        <QuickOutboundScanner
          skuCatalog={catalog}
          initialActiveSession={initialActiveSession}
        />
      )}
    </div>
  );
}
