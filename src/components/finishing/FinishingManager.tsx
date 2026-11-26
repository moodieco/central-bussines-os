"use client";

import { useState } from "react";
import { CheckCircle2, Plus, X } from "lucide-react";

interface VariantOpt {
  id: string;
  sku: string;
  product_name: string;
  color: string;
  size: string;
}

interface FinishingBatchRow {
  id: string;
  batch_code: string;
  total_qty: number;
  completed_qty: number;
  rejected_qty: number;
  status: "pending" | "in_progress" | "completed";
  notes: string | null;
  created_at: string;
  sku: string;
  product_name: string;
}

export function FinishingManager({
  variants,
  initialBatches,
}: {
  variants: VariantOpt[];
  initialBatches: FinishingBatchRow[];
}) {
  const [batches, setBatches] = useState<FinishingBatchRow[]>(initialBatches);
  const [showModal, setShowModal] = useState(false);
  const [activeBatch, setActiveBatch] = useState<FinishingBatchRow | null>(null);
  const [variantId, setVariantId] = useState(variants[0]?.id ?? "");
  const [totalQty, setTotalQty] = useState(10);
  const [notes, setNotes] = useState("");
  const [passedQty, setPassedQty] = useState(0);
  const [rejectedQty, setRejectedQty] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const res = await fetch("/api/finishing");
    if (res.ok) {
      const json = await res.json();
      const mapped: FinishingBatchRow[] = (json.batches ?? []).map(
        (b: {
          id: string;
          batch_code: string;
          total_qty: number;
          completed_qty: number;
          rejected_qty: number;
          status: "pending" | "in_progress" | "completed";
          notes: string | null;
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
        }) => {
          const pv = Array.isArray(b.product_variants)
            ? b.product_variants[0]
            : b.product_variants;
          const prod = pv
            ? Array.isArray(pv.products)
              ? pv.products[0]
              : pv.products
            : null;
          return {
            id: b.id,
            batch_code: b.batch_code,
            total_qty: b.total_qty,
            completed_qty: b.completed_qty,
            rejected_qty: b.rejected_qty,
            status: b.status,
            notes: b.notes,
            created_at: b.created_at,
            sku: pv?.sku ?? "-",
            product_name: prod?.name ?? "Produk",
          };
        }
      );
      setBatches(mapped);
    }
  }

  async function handleCreateBatch(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/finishing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variant_id: variantId, total_qty: totalQty, notes }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Gagal membuat batch");
        return;
      }
      setShowModal(false);
      setNotes("");
      await refresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateProgress(e: React.FormEvent) {
    e.preventDefault();
    if (!activeBatch) return;
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/finishing", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batch_id: activeBatch.id,
          passed_qty: passedQty,
          rejected_qty: rejectedQty,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Gagal update progress QC");
        return;
      }
      setActiveBatch(null);
      setPassedQty(0);
      setRejectedQty(0);
      await refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Finishing &amp; Quality Control
          </h1>
          <p className="text-sm text-slate-500">
            Antrean QC, pelabelan, dan konversi ke Ready Stock
          </p>
        </div>
        <button
          onClick={() => {
            setError(null);
            setShowModal(true);
          }}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 text-white px-4 py-2 text-sm font-medium hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" />
          Buat Batch Finishing
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left font-medium px-5 py-3">Batch</th>
                <th className="text-left font-medium px-5 py-3">SKU / Produk</th>
                <th className="text-right font-medium px-5 py-3">Progress QC</th>
                <th className="text-right font-medium px-5 py-3">Reject</th>
                <th className="text-left font-medium px-5 py-3">Status</th>
                <th className="text-right font-medium px-5 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batches.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-slate-500">
                    Belum ada antrean finishing.
                  </td>
                </tr>
              ) : (
                batches.map((b) => (
                  <tr key={b.id}>
                    <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-900">
                      {b.batch_code}
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-mono text-xs font-semibold text-slate-900">
                        {b.sku}
                      </p>
                      <p className="text-xs text-slate-500">{b.product_name}</p>
                    </td>
                    <td className="px-5 py-3.5 text-right font-medium text-slate-900">
                      {b.completed_qty} / {b.total_qty}
                    </td>
                    <td className="px-5 py-3.5 text-right text-red-600 font-medium">
                      {b.rejected_qty}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${
                          b.status === "completed"
                            ? "bg-emerald-50 text-emerald-700"
                            : b.status === "in_progress"
                            ? "bg-amber-50 text-amber-700"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {b.status === "completed" && (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        {b.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {b.status !== "completed" && (
                        <button
                          onClick={() => {
                            setError(null);
                            setPassedQty(0);
                            setRejectedQty(0);
                            setActiveBatch(b);
                          }}
                          className="text-xs font-medium px-3 py-1.5 rounded-lg bg-slate-900 text-white hover:bg-slate-800"
                        >
                          Input QC
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Batch Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-slate-900">
                Buat Batch Finishing
              </h3>
              <button onClick={() => setShowModal(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            {error && (
              <div className="mb-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            )}
            <form onSubmit={handleCreateBatch} className="space-y-3">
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
                      {v.sku} — {v.product_name} ({v.color}/{v.size})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Jumlah Barang
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={totalQty}
                  onChange={(e) => setTotalQty(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catatan (opsional)
                </label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Pasang hangtag & lipat"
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
                  {saving ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Input QC Modal */}
      {activeBatch && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-slate-900">
                Input QC — {activeBatch.batch_code}
              </h3>
              <button onClick={() => setActiveBatch(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Sisa belum diproses:{" "}
              <strong>
                {activeBatch.total_qty -
                  activeBatch.completed_qty -
                  activeBatch.rejected_qty}{" "}
                pcs
              </strong>
              . Barang yang lolos QC otomatis masuk ke Ready Stock.
            </p>
            {error && (
              <div className="mb-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            )}
            <form onSubmit={handleUpdateProgress} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Lolos QC (Masuk Ready Stock)
                </label>
                <input
                  type="number"
                  min={0}
                  value={passedQty}
                  onChange={(e) => setPassedQty(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Reject / Perlu Rework
                </label>
                <input
                  type="number"
                  min={0}
                  value={rejectedQty}
                  onChange={(e) => setRejectedQty(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveBatch(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium"
                >
                  {saving ? "Menyimpan..." : "Simpan Hasil QC"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
