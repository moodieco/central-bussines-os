"use client";

import { useState } from "react";
import { Check, Plus, Trash2, X } from "lucide-react";
import { ConfirmActionDialog } from "@/components/kit/confirm-dialog";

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
  const [adjRows, setAdjRows] = useState<Array<{ variant_id: string; physical_qty: string }>>([
    { variant_id: variants[0]?.id ?? "", physical_qty: "" },
  ]);
  const [reason, setReason] = useState("Selisih stock opname");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [confirmResolveReq, setConfirmResolveReq] = useState<{ id: string; approve: boolean; code: string } | null>(null);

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

  function requestCreate(e: React.FormEvent) {
    e.preventDefault();
    const valid = adjRows.filter((r) => r.variant_id && r.physical_qty !== "");
    if (valid.length === 0) return;
    setConfirmCreateOpen(true);
  }

  async function executeCreate() {
    const valid = adjRows.filter((r) => r.variant_id && r.physical_qty !== "");
    if (valid.length === 0) return;
    setConfirmCreateOpen(false);
    setSaving(true);
    try {
      const res = await fetch("/api/adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: valid.map((r) => ({
            variant_id: r.variant_id,
            physical_qty: Number(r.physical_qty),
          })),
          reason,
          notes,
        }),
      });
      if (res.ok) {
        setShowModal(false);
        setAdjRows([{ variant_id: variants[0]?.id ?? "", physical_qty: "" }]);
        setNotes("");
        await refresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function executeResolve() {
    if (!confirmResolveReq) return;
    const req = confirmResolveReq;
    setConfirmResolveReq(null);
    setSaving(true);
    const res = await fetch("/api/adjustments", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: req.id, approve: req.approve }),
    });
    setSaving(false);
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
                            onClick={() => setConfirmResolveReq({ id: r.id, approve: true, code: r.adjustment_code })}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                          >
                            <Check className="h-3 w-3" />
                            Approve
                          </button>
                          <button
                            onClick={() => setConfirmResolveReq({ id: r.id, approve: false, code: r.adjustment_code })}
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
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-slate-900">
                Ajukan Stock Adjustment
              </h3>
              <button onClick={() => setShowModal(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={requestCreate} className="space-y-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">Daftar SKU &amp; Jumlah Fisik ({adjRows.length})</label>
                  <button
                    type="button"
                    onClick={() =>
                      setAdjRows((prev) => [
                        ...prev,
                        { variant_id: prev[prev.length - 1]?.variant_id ?? variants[0]?.id ?? "", physical_qty: "" },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-medium hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Tambah
                  </button>
                </div>
                {adjRows.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      required
                      value={row.variant_id}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAdjRows((prev) => prev.map((r, i) => (i === idx ? { ...r, variant_id: val } : r)));
                      }}
                      className="col-span-8 h-9 rounded-lg border border-slate-300 px-2.5 text-xs bg-white"
                    >
                      {variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.sku} — {v.product_name} (Sistem: {v.available_qty})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={0}
                      required
                      placeholder="Jumlah"
                      value={row.physical_qty}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAdjRows((prev) => prev.map((r, i) => (i === idx ? { ...r, physical_qty: val } : r)));
                      }}
                      className={`${adjRows.length > 1 ? "col-span-3" : "col-span-4"} h-9 rounded-lg border border-slate-300 px-2.5 text-xs`}
                    />
                    {adjRows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setAdjRows((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 text-red-500 flex justify-center"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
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
      <ConfirmActionDialog
        open={confirmCreateOpen}
        onCancel={() => setConfirmCreateOpen(false)}
        onConfirm={executeCreate}
        loading={saving}
        title="Ajukan Stock Adjustment?"
        description={`Kirim ${adjRows.filter((r) => r.variant_id && r.physical_qty !== "").length} item opname dengan alasan "${reason}"?`}
        confirmLabel="Ya, Ajukan"
      />

      <ConfirmActionDialog
        open={Boolean(confirmResolveReq)}
        onCancel={() => setConfirmResolveReq(null)}
        onConfirm={executeResolve}
        loading={saving}
        destructive={!confirmResolveReq?.approve}
        title={
          confirmResolveReq?.approve
            ? `Approve Adjustment ${confirmResolveReq.code}?`
            : `Reject Adjustment ${confirmResolveReq?.code ?? ""}?`
        }
        description={
          confirmResolveReq?.approve
            ? "Stok varian akan disesuaikan mengikuti jumlah fisik hasil opname."
            : "Pengajuan adjustment akan ditolak dan stok tidak berubah."
        }
        confirmLabel={confirmResolveReq?.approve ? "Ya, Approve" : "Ya, Reject"}
      />
    </div>
  );
}
