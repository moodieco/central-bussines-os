"use client";

import { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";

interface VariantOpt {
  id: string;
  sku: string;
  product_name: string;
  available_qty: number;
}

interface RequestRow {
  id: string;
  request_code: string;
  sku: string;
  product_name: string;
  quantity: number;
  purpose: string;
  status: "pending" | "approved" | "completed" | "rejected";
  requester_name: string;
  created_at: string;
}

export function RequestsManager({
  variants,
  initialRequests,
  canCreate,
  canManageStatus,
}: {
  variants: VariantOpt[];
  initialRequests: RequestRow[];
  canCreate: boolean;
  canManageStatus: boolean;
}) {
  const [rows, setRows] = useState<RequestRow[]>(initialRequests);
  const [showModal, setShowModal] = useState(false);
  const [reqRows, setReqRows] = useState<Array<{ variant_id: string; quantity: string }>>([
    { variant_id: variants[0]?.id ?? "", quantity: "" },
  ]);
  const [purpose, setPurpose] = useState("Photoshoot");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  async function refresh() {
    const res = await fetch("/api/requests");
    if (res.ok) {
      const json = await res.json();
      const mapped: RequestRow[] = (json.requests ?? []).map(
        (r: {
          id: string;
          request_code: string;
          quantity: number;
          purpose: string;
          status: "pending" | "approved" | "completed" | "rejected";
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
          const pv = Array.isArray(r.product_variants)
            ? r.product_variants[0]
            : r.product_variants;
          const prod = pv
            ? Array.isArray(pv.products)
              ? pv.products[0]
              : pv.products
            : null;
          const req = Array.isArray(r.requester) ? r.requester[0] : r.requester;
          return {
            id: r.id,
            request_code: r.request_code,
            sku: pv?.sku ?? "-",
            product_name: prod?.name ?? "Produk",
            quantity: r.quantity,
            purpose: r.purpose,
            status: r.status,
            requester_name: req?.full_name ?? "-",
            created_at: r.created_at,
          };
        }
      );
      setRows(mapped);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const valid = reqRows.filter((r) => r.variant_id && Number(r.quantity) > 0);
    if (valid.length === 0) return;
    setSaving(true);
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: valid.map((r) => ({
            variant_id: r.variant_id,
            quantity: Number(r.quantity),
          })),
          purpose,
          notes,
        }),
      });
      if (res.ok) {
        setShowModal(false);
        setReqRows([{ variant_id: variants[0]?.id ?? "", quantity: "" }]);
        setNotes("");
        await refresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(
    id: string,
    status: "approved" | "completed" | "rejected"
  ) {
    const res = await fetch("/api/requests", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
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
            Marketing Stock Requests
          </h1>
          <p className="text-sm text-slate-500">
            Permintaan produk untuk photoshoot, konten, influencer, atau campaign
          </p>
        </div>
        {canCreate && (
          <button
            onClick={() => setShowModal(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 text-white px-4 py-2 text-sm font-medium hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            Buat Request
          </button>
        )}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left font-medium px-5 py-3">Request</th>
                <th className="text-left font-medium px-5 py-3">SKU</th>
                <th className="text-right font-medium px-5 py-3">Qty</th>
                <th className="text-left font-medium px-5 py-3">Keperluan</th>
                <th className="text-left font-medium px-5 py-3">Pemohon</th>
                <th className="text-left font-medium px-5 py-3">Status</th>
                <th className="text-right font-medium px-5 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-slate-500">
                    Belum ada permintaan produk dari tim marketing.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-900">
                      {r.request_code}
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-mono text-xs font-semibold">{r.sku}</p>
                      <p className="text-xs text-slate-500">{r.product_name}</p>
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold">
                      {r.quantity} pcs
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-700">
                      {r.purpose}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">
                      {r.requester_name}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${
                          r.status === "completed"
                            ? "bg-emerald-50 text-emerald-700"
                            : r.status === "approved"
                            ? "bg-blue-50 text-blue-700"
                            : r.status === "rejected"
                            ? "bg-red-50 text-red-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right space-x-1.5">
                      {canManageStatus && r.status === "pending" && (
                        <>
                          <button
                            onClick={() => updateStatus(r.id, "approved")}
                            className="px-2.5 py-1 rounded bg-slate-900 text-white text-xs font-medium"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => updateStatus(r.id, "rejected")}
                            className="px-2.5 py-1 rounded border border-red-200 text-red-600 text-xs font-medium"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {canManageStatus && r.status === "approved" && (
                        <button
                          onClick={() => updateStatus(r.id, "completed")}
                          className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-medium"
                        >
                          Selesai (Diambil)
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

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-slate-900">
                Buat Request Produk
              </h3>
              <button onClick={() => setShowModal(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">Daftar Produk / SKU &amp; Jumlah ({reqRows.length})</label>
                  <button
                    type="button"
                    onClick={() =>
                      setReqRows((prev) => [
                        ...prev,
                        { variant_id: prev[prev.length - 1]?.variant_id ?? variants[0]?.id ?? "", quantity: "" },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-medium hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Tambah
                  </button>
                </div>
                {reqRows.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      required
                      value={row.variant_id}
                      onChange={(e) => {
                        const val = e.target.value;
                        setReqRows((prev) => prev.map((r, i) => (i === idx ? { ...r, variant_id: val } : r)));
                      }}
                      className="col-span-8 h-9 rounded-lg border border-slate-300 px-2.5 text-xs bg-white"
                    >
                      {variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.sku} — {v.product_name} (Tersedia: {v.available_qty})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      required
                      placeholder="Jumlah"
                      value={row.quantity}
                      onChange={(e) => {
                        const val = e.target.value;
                        setReqRows((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: val } : r)));
                      }}
                      className={`${reqRows.length > 1 ? "col-span-3" : "col-span-4"} h-9 rounded-lg border border-slate-300 px-2.5 text-xs`}
                    />
                    {reqRows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setReqRows((prev) => prev.filter((_, i) => i !== idx))}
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
                  Keperluan
                </label>
                <select
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="Photoshoot">Photoshoot</option>
                  <option value="Content Production">Content Production</option>
                  <option value="Influencer">Influencer</option>
                  <option value="Sample">Sample</option>
                  <option value="Campaign">Campaign</option>
                  <option value="Live Streaming">Live Streaming</option>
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
                  {saving ? "Mengirim..." : "Kirim Request"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
