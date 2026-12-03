"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, History, Plus, Tags, X } from "lucide-react";
import { formatIDR } from "@/lib/core/format";

interface VariantOption {
  id: string;
  sku: string;
  color: string;
  size: string;
  product_name: string;
}

interface HppVersionRow {
  id: string;
  variant_id: string;
  version_no: number;
  cost_type: string;
  unit_cost: number;
  cost_components: Record<string, number>;
  effective_date: string;
  change_reason: string;
  approval_status: string;
  is_current: boolean;
  created_at: string;
  product_variants?: {
    sku: string;
    color: string;
    size: string;
    products?: { name: string; product_code: string } | null;
  } | null;
}

const COST_TYPE_LABELS: Record<string, string> = {
  standard_hpp: "Standard HPP",
  actual_purchase_cost: "Actual Purchase Cost",
  actual_production_cost: "Actual Production Cost",
  carrying_cost: "Inventory Carrying Cost",
};

export function HppManager({
  variants,
  versions,
  canManage,
  canApprove,
  migrationReady,
}: {
  variants: VariantOption[];
  versions: HppVersionRow[];
  canManage: boolean;
  canApprove: boolean;
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [showForm, setShowForm] = useState(false);
  const [variantId, setVariantId] = useState(variants[0]?.id ?? "");
  const [costType, setCostType] = useState("standard_hpp");
  const [materialCost, setMaterialCost] = useState("0");
  const [laborCost, setLaborCost] = useState("0");
  const [overheadCost, setOverheadCost] = useState("0");
  const [manualTotal, setManualTotal] = useState("");
  const [effectiveDate, setEffectiveDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const componentSum =
    (Number(materialCost) || 0) +
    (Number(laborCost) || 0) +
    (Number(overheadCost) || 0);
  const finalUnitCost =
    manualTotal !== "" ? Number(manualTotal) || 0 : componentSum;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await fetch("/api/finance/hpp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        variant_id: variantId,
        cost_type: costType,
        unit_cost: finalUnitCost,
        cost_components: {
          material: Number(materialCost) || 0,
          labor: Number(laborCost) || 0,
          overhead: Number(overheadCost) || 0,
        },
        effective_date: effectiveDate,
        change_reason: reason,
        auto_approve: canApprove,
      }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "Gagal menyimpan versi HPP");
      return;
    }
    setShowForm(false);
    setReason("");
    setManualTotal("");
    router.refresh();
  }

  async function handleApproval(id: string, action: "approve" | "reject") {
    await fetch("/api/finance/hpp", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action }),
    });
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Cost & HPP Management
          </h1>
          <p className="text-sm text-slate-500">
            Setiap perubahan HPP membuat versi baru (append-only). HPP historis
            dan biaya stok lama tidak pernah tertimpa.
          </p>
        </div>
        {canManage && migrationReady && variants.length > 0 && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Input Versi HPP Baru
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

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Tags className="h-4 w-4 text-emerald-600" />
              Buat Versi HPP Baru
            </h2>
            <button type="button" onClick={() => setShowForm(false)}>
              <X className="h-4 w-4 text-slate-400" />
            </button>
          </div>
          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Produk / SKU Varian *
              </label>
              <select
                value={variantId}
                onChange={(e) => setVariantId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                {variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.sku} — {v.product_name} ({v.color} / {v.size})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Basis Biaya (Cost Type) *
              </label>
              <select
                value={costType}
                onChange={(e) => setCostType(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="standard_hpp">Standard HPP</option>
                <option value="actual_purchase_cost">Actual Purchase Cost</option>
                <option value="actual_production_cost">Actual Production Cost</option>
                <option value="carrying_cost">Inventory Carrying Cost</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Tanggal Efektif *
              </label>
              <input
                type="date"
                required
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-slate-50 p-3 rounded-lg">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Komponen Bahan (Material)
              </label>
              <input
                type="number"
                min="0"
                value={materialCost}
                onChange={(e) => setMaterialCost(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Komponen Jahit / Tenaga (Labor)
              </label>
              <input
                type="number"
                min="0"
                value={laborCost}
                onChange={(e) => setLaborCost(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Overhead & Packaging
              </label>
              <input
                type="number"
                min="0"
                value={overheadCost}
                onChange={(e) => setOverheadCost(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Total HPP / Unit (Override)
              </label>
              <input
                type="number"
                min="0"
                placeholder={String(componentSum)}
                value={manualTotal}
                onChange={(e) => setManualTotal(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm bg-white font-semibold"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Alasan Perubahan HPP *
              </label>
              <input
                required
                placeholder="Misal: Kenaikan harga kain batch Q4"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-600">
                HPP Final:{" "}
                <strong className="text-slate-900">{formatIDR(finalUnitCost)}</strong>
              </span>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium"
              >
                {saving ? "Menyimpan..." : "Simpan Versi"}
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center gap-2">
          <History className="h-4 w-4 text-emerald-600" />
          <h2 className="text-sm font-semibold text-slate-900">
            Riwayat Versi HPP (Immutable Version History)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left px-5 py-3">SKU & Produk</th>
                <th className="text-left px-5 py-3">Versi</th>
                <th className="text-left px-5 py-3">Basis Biaya</th>
                <th className="text-right px-5 py-3">HPP / Unit</th>
                <th className="text-left px-5 py-3">Efektif</th>
                <th className="text-left px-5 py-3">Alasan Perubahan</th>
                <th className="text-left px-5 py-3">Status</th>
                <th className="text-right px-5 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {versions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-slate-500">
                    Belum ada versi HPP yang dicatat.
                  </td>
                </tr>
              ) : (
                versions.map((v) => (
                  <tr key={v.id}>
                    <td className="px-5 py-3">
                      <p className="font-mono text-xs font-semibold text-slate-900">
                        {v.product_variants?.sku ?? "-"}
                      </p>
                      <p className="text-xs text-slate-400">
                        {v.product_variants?.products?.name ?? ""} (
                        {v.product_variants?.color}/{v.product_variants?.size})
                      </p>
                    </td>
                    <td className="px-5 py-3">
                      <span className="font-mono text-xs font-semibold">
                        v{v.version_no}
                      </span>
                      {v.is_current && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-semibold">
                          AKTIF
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-700">
                      {COST_TYPE_LABELS[v.cost_type] ?? v.cost_type}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-slate-900">
                      {formatIDR(v.unit_cost)}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-500">
                      {v.effective_date}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600 max-w-xs truncate">
                      {v.change_reason}
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          v.approval_status === "approved"
                            ? "bg-emerald-50 text-emerald-700"
                            : v.approval_status === "rejected"
                            ? "bg-red-50 text-red-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {v.approval_status}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right">
                      {canApprove && v.approval_status === "pending" && (
                        <div className="inline-flex gap-1">
                          <button
                            onClick={() => handleApproval(v.id, "approve")}
                            className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700"
                            title="Approve"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleApproval(v.id, "reject")}
                            className="p-1.5 rounded-lg bg-red-50 text-red-700"
                            title="Reject"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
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
