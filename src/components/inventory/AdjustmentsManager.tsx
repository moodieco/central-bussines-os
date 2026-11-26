"use client";

import { useState } from "react";
import { Check, Plus, X } from "lucide-react";

interface VariantOpt {
  id: string;
  sku: string;
  product_name: string;
  available_qty: number;
}

interface AdjustmentRow {
  id: string;
  adjustment_code: string;
  sku: string;
  product_name: string;
  system_qty: number;
  physical_qty: number;
  quantity_delta: number;
  reason: string;
  status: "pending" | "approved" | "rejected";
  requester_name: string;
  created_at: string;
}

export function AdjustmentsManager({
  variants,
  initialAdjustments,
  canApprove,
}: {
  variants: VariantOpt[];
  initialAdjustments: AdjustmentRow[];
  canApprove: boolean;
}) {
  const [rows, setRows] = useState<AdjustmentRow[]>(initialAdjustments);
  const [showModal, setShowModal] = useState(false);
  const [variantId, setVariantId] = useState(variants[0]?.id ?? "");
  const [physicalQty, setPhysicalQty] = useState(0);
  const [reason, setReason] = useState("Selisih stock opname");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  async function refresh() {
    const res = await fetch("/api/adjustments");
    if (res.ok) {
      const json = await res.json();
      const mapped: AdjustmentRow[] = (json.adjustments ?? []).map(
        (a: {
          id: string;
          adjustment_code: string;
          system_qty: number;
          physical_qty: number;
          quantity_delta: number;
          reason: string;
          status: "pending" | "approved" | "rejected";
          created_at: string;
          product_variants:
            | {
                sku: string;
                products: { name: string } | { name: string }[] | null;
              }
            | {
                sku: string;
                products: { name: string } | { name: string }[] | null;
              }[]
            | null;
          requester: { full_name: string } | { full_name: string }[] | null;
        }) => {
          const pv = Array.isArray(a.product_variants)
            ? a.product_variants[0]
            : a.product_variants;
          const prod = pv
            ? Array.isArray(pv.products)
              ? pv.products[0]
              : pv.products
            : null;
          const req = Array.isArray(a.requester) ? a.requester[0] : a.requester;
          return {
            id: a.id,
            adjustment_code: a.adjustment_code,
            sku: pv?.sku ?? "-",
            product_name: prod?.name ?? "Produk",
            system_qty: a.system_qty,
            physical_qty: a.physical_qty,
            quantity_delta: a.quantity_delta,
            reason: a.reason,
            status: a.status,
            requester_name: req?.full_name ?? "-",
            created_at: a.created_at,
          };
        }
      );
      setRows(mapped);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          variant_id: variantId,
          physical_qty: physicalQty,
          reason,
          notes,
        }),
      });
      if (res.ok) {
        setShowModal(false);
        setNotes("");
        await refresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleResolve(id: string, approve: boolean) {
    const res = await fetch("/api/adjustments", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, approve }),
    });
    if (res.ok) {
      await refresh();
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Stock Adjustment &amp; Opname
          </h1>
          <p className="text-sm text-slate-500">
            Koreksi selisih stok fisik dengan persetujuan Owner / Admin
          </p>
        </div>
        <button
          onClick={() => setShowModal(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 text-white px-4 py-2 text-sm font-medium hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" />
          Ajukan Adjustment
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left font-medium px-5 py-3">Kode</th>
                <th className="text-left font-medium px-5 py-3">SKU</th>
                <th className="text-right font-medium px-5 py-3">Sistem → Fisik</th>
                <th className="text-right font-medium px-5 py-3">Selisih</th>
                <th className="text-left font-medium px-5 py-3">Alasan</th>
                <th className="text-left font-medium px-5 py-3">Status</th>
                <th className="text-right font-medium px-5 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-slate-500">
                    Belum ada pengajuan stock adjustment.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-900">
                      {r.adjustment_code}
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-mono text-xs font-semibold">{r.sku}</p>
                      <p className="text-xs text-slate-500">{r.product_name}</p>
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs text-slate-600">
                      {r.system_qty} → {r.physical_qty}
                    </td>
                    <td
                      className={`px-5 py-3.5 text-right font-semibold ${
                        r.quantity_delta >= 0
                          ? "text-emerald-600"
                          : "text-red-600"
                      }`}
                    >
                      {r.quantity_delta >= 0
                        ? `+${r.quantity_delta}`
                        : r.quantity_delta}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-700">
                      {r.reason}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${
                          r.status === "approved"
                            ? "bg-emerald-50 text-emerald-700"
                            : r.status === "rejected"
                            ? "bg-red-50 text-red-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right space-x-1.5">
                      {canApprove && r.status === "pending" && (
                        <>
                          <button
                            onClick={() => handleResolve(r.id, true)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                          >
                            <Check className="h-3 w-3" />
                            Approve
                          </button>
                          <button
                            onClick={() => handleResolve(r.id, false)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-200 text-red-600 text-xs font-medium hover:bg-red-50"
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-slate-900">
                Ajukan Stock Adjustment
              </h3>
              <button onClick={() => setShowModal(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Pilih SKU
                </label>
                <select
                  value={variantId}
                  onChange={(e) => setVariantId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {variants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.sku} — {v.product_name} (Sistem: {v.available_qty})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Jumlah Fisik Aktual (pcs)
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={physicalQty}
                  onChange={(e) => setPhysicalQty(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Alasan
                </label>
                <select
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="Selisih stock opname">Selisih stock opname</option>
                  <option value="Barang rusak">Barang rusak</option>
                  <option value="Barang hilang">Barang hilang</option>
                  <option value="Salah input Stock In">Salah input Stock In</option>
                  <option value="Salah scan">Salah scan</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catatan (opsional)
                </label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium"
                >
                  {saving ? "Mengirim..." : "Kirim Pengajuan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
