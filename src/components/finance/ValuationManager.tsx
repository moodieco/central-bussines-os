"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Layers, Plus, X } from "lucide-react";
import { formatIDR } from "@/lib/core/format";

interface VariantOption {
  id: string;
  sku: string;
  color: string;
  size: string;
  product_name: string;
}

interface BatchRow {
  id: string;
  batch_code: string;
  variant_id: string;
  source_type: string;
  cost_basis: string;
  initial_qty: number;
  remaining_qty: number;
  unit_cost: number;
  received_at: string;
  product_variants?: {
    sku: string;
    color: string;
    size: string;
    products?: { name: string } | null;
  } | null;
}

interface CogsRow {
  id: string;
  costing_method: string;
  qty_issued: number;
  unit_cost: number;
  total_cost: number;
  movement_reference: string | null;
  issued_at: string;
  product_variants?: { sku: string } | null;
  inventory_batches?: { batch_code: string } | null;
}

export function ValuationManager({
  variants,
  batches,
  cogsIssues,
  canManage,
  migrationReady,
}: {
  variants: VariantOption[];
  batches: BatchRow[];
  cogsIssues: CogsRow[];
  canManage: boolean;
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [showReceipt, setShowReceipt] = useState(false);
  const [variantId, setVariantId] = useState(variants[0]?.id ?? "");
  const [qty, setQty] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [sourceType, setSourceType] = useState("opening_balance");
  const [costBasis, setCostBasis] = useState("actual_purchase_cost");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const totalRemainingUnits = batches.reduce(
    (s, b) => s + Number(b.remaining_qty),
    0
  );
  const totalAssetValue = batches.reduce(
    (s, b) => s + Number(b.remaining_qty) * Number(b.unit_cost),
    0
  );
  const totalCogi = cogsIssues.reduce((s, c) => s + Number(c.total_cost), 0);

  // Per-SKU Valuation Summary (shows Weighted Average vs Layered FIFO)
  const skuMap = new Map<
    string,
    { sku: string; name: string; qty: number; value: number; batchCount: number }
  >();
  for (const b of batches) {
    if (b.remaining_qty <= 0) continue;
    const sku = b.product_variants?.sku ?? b.variant_id;
    const name = b.product_variants?.products?.name ?? "";
    const cur = skuMap.get(b.variant_id) ?? {
      sku,
      name,
      qty: 0,
      value: 0,
      batchCount: 0,
    };
    cur.qty += Number(b.remaining_qty);
    cur.value += Number(b.remaining_qty) * Number(b.unit_cost);
    cur.batchCount += 1;
    skuMap.set(b.variant_id, cur);
  }
  const skuSummaries = Array.from(skuMap.values());

  async function handleAddBatch(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await fetch("/api/finance/valuation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "receipt",
        variant_id: variantId,
        qty: Number(qty),
        unit_cost: Number(unitCost),
        source_type: sourceType,
        cost_basis: costBasis,
        notes: notes || null,
      }),
    });
    setSaving(false);
    if (res.ok) {
      setShowReceipt(false);
      setQty("");
      setUnitCost("");
      setNotes("");
      router.refresh();
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Inventory Valuation & Costing
          </h1>
          <p className="text-sm text-slate-500">
            Valuasi per batch (FIFO, Weighted Average, Specific ID). Stok lama
            mempertahankan biaya historisnya saat HPP baru masuk.
          </p>
        </div>
        {canManage && migrationReady && variants.length > 0 && (
          <button
            onClick={() => setShowReceipt((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Tambah Batch Valuasi
          </button>
        )}
      </div>

      {!migrationReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          Jalankan migrasi{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0011_cost_hpp_inventory_batches.sql
          </code>{" "}
          di Supabase SQL Editor terlebih dahulu.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Total Nilai Persediaan</p>
          <p className="text-2xl font-semibold text-slate-900 mt-1">
            {formatIDR(totalAssetValue)}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Total Unit Tersisa (Batch)</p>
          <p className="text-2xl font-semibold text-slate-900 mt-1">
            {totalRemainingUnits.toLocaleString("id-ID")} pcs
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">
            Total Cost of Goods Issued (COGI)
          </p>
          <p className="text-2xl font-semibold text-slate-900 mt-1">
            {formatIDR(totalCogi)}
          </p>
        </div>
      </div>

      {showReceipt && (
        <form
          onSubmit={handleAddBatch}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Catat Batch Biaya Persediaan
            </h2>
            <button type="button" onClick={() => setShowReceipt(false)}>
              <X className="h-4 w-4 text-slate-400" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={variantId}
              onChange={(e) => setVariantId(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.sku} — {v.product_name}
                </option>
              ))}
            </select>
            <input
              type="number"
              required
              min="1"
              placeholder="Jumlah Unit (Qty)"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              type="number"
              required
              min="0"
              placeholder="Biaya / Unit (Rp)"
              value={unitCost}
              onChange={(e) => setUnitCost(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <select
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="opening_balance">Opening Balance</option>
              <option value="stock_in">Stock In Purchase</option>
              <option value="production">Production Batch</option>
              <option value="adjustment">Adjustment</option>
            </select>
            <select
              value={costBasis}
              onChange={(e) => setCostBasis(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="actual_purchase_cost">Actual Purchase Cost</option>
              <option value="actual_production_cost">Actual Production Cost</option>
              <option value="standard_hpp">Standard HPP</option>
            </select>
            <input
              placeholder="Catatan Batch"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium"
            >
              {saving ? "Menyimpan..." : "Simpan Batch"}
            </button>
          </div>
        </form>
      )}

      {/* SKU Summary */}
      {skuSummaries.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center gap-2">
            <Layers className="h-4 w-4 text-emerald-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Ringkasan Valuasi per SKU (Weighted Average & Total Layer)
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="text-left px-5 py-2.5">SKU</th>
                  <th className="text-left px-5 py-2.5">Produk</th>
                  <th className="text-right px-5 py-2.5">Batch Aktif</th>
                  <th className="text-right px-5 py-2.5">Qty Tersisa</th>
                  <th className="text-right px-5 py-2.5">Weighted Avg / Unit</th>
                  <th className="text-right px-5 py-2.5">Total Nilai Aset</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {skuSummaries.map((s) => (
                  <tr key={s.sku}>
                    <td className="px-5 py-2.5 font-mono text-xs font-semibold">
                      {s.sku}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-slate-600">
                      {s.name}
                    </td>
                    <td className="px-5 py-2.5 text-right text-xs">
                      {s.batchCount}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono text-xs">
                      {s.qty}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono text-xs">
                      {formatIDR(s.qty > 0 ? s.value / s.qty : 0)}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono text-xs font-semibold text-slate-900">
                      {formatIDR(s.value)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Batch History */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100">
          <h2 className="text-sm font-semibold text-slate-900">
            Inventory Batches (Layer Biaya Historis)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left px-5 py-2.5">Kode Batch</th>
                <th className="text-left px-5 py-2.5">SKU</th>
                <th className="text-left px-5 py-2.5">Sumber / Basis</th>
                <th className="text-right px-5 py-2.5">Awal</th>
                <th className="text-right px-5 py-2.5">Sisa</th>
                <th className="text-right px-5 py-2.5">Biaya / Unit</th>
                <th className="text-right px-5 py-2.5">Sisa Nilai</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batches.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-slate-500">
                    Belum ada inventory batch.
                  </td>
                </tr>
              ) : (
                batches.map((b) => (
                  <tr key={b.id}>
                    <td className="px-5 py-2.5 font-mono text-xs font-semibold">
                      {b.batch_code}
                    </td>
                    <td className="px-5 py-2.5 font-mono text-xs">
                      {b.product_variants?.sku ?? "-"}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-slate-500">
                      {b.source_type} · {b.cost_basis}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono text-xs">
                      {b.initial_qty}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono text-xs font-semibold">
                      {b.remaining_qty}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono text-xs">
                      {formatIDR(b.unit_cost)}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono text-xs font-semibold text-emerald-700">
                      {formatIDR(Number(b.remaining_qty) * Number(b.unit_cost))}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
