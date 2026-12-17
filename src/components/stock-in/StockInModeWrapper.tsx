"use client";

import { useState } from "react";
import { AlertTriangle, ClipboardCheck } from "lucide-react";
import {
  WarehouseProductionReceivingTable,
  type WarehousePoRow,
} from "./WarehouseProductionReceivingTable";
import { StockInForm } from "./StockInForm";

interface VariantOption {
  id: string;
  sku: string;
  color: string;
  size: string;
  product_name: string;
  available_qty: number;
  has_hpp?: boolean;
  latest_hpp?: number | null;
}

interface RecentStockIn {
  id: string;
  reference_no: string;
  supplier_or_source: string | null;
  notes: string | null;
  created_at: string;
  user_name: string;
  items: {
    sku: string;
    product_name: string;
    quantity: number;
  }[];
}

export function StockInModeWrapper({
  orders,
  variants,
  recentTransactions,
  canViewHpp = false,
}: {
  orders: WarehousePoRow[];
  variants: VariantOption[];
  recentTransactions: RecentStockIn[];
  canViewHpp?: boolean;
}) {
  const [mode, setMode] = useState<"po" | "manual">("po");

  return (
    <div className="space-y-6">
      {/* Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">
            Stock In — Penerimaan Barang
          </h1>
          <p className="text-sm text-muted-foreground">
            {mode === "po"
              ? "Terima barang jadi berdasarkan Production Order aktif dari tim Produksi."
              : "Mode Force Input Manual — wajib mengisi alasan penerimaan di luar Production Order."}
          </p>
        </div>

        <div className="inline-flex p-1 rounded-xl bg-muted border border-border self-start">
          <button
            type="button"
            onClick={() => setMode("po")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all ${
              mode === "po"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            Penerimaan PO
          </button>
          <button
            type="button"
            onClick={() => setMode("manual")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all ${
              mode === "manual"
                ? "bg-amber-600 text-white shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            Force Input (Manual)
          </button>
        </div>
      </div>

      {mode === "po" ? (
        <WarehouseProductionReceivingTable orders={orders} />
      ) : (
        <StockInForm
          variants={variants}
          recentTransactions={recentTransactions}
          canViewHpp={canViewHpp}
          forceManualMode
        />
      )}
    </div>
  );
}
