"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, CheckCircle2, Plus, Send, Trash2 } from "lucide-react";
import { ConfirmActionDialog } from "@/components/kit/confirm-dialog";
import type { CachedSkuInfo } from "@/lib/scanner/scan-engine";

interface ManualRow {
  productName: string;
  variantId: string;
  quantity: string;
}

interface ManualStockOutFormProps {
  skuCatalog: CachedSkuInfo[];
  onStockUpdated?: (updates: { sku: string; stock_after: number }[]) => void;
}

export function ManualStockOutForm({
  skuCatalog,
  onStockUpdated,
}: ManualStockOutFormProps) {
  const router = useRouter();

  const productNames = useMemo(() => {
    const set = new Set<string>();
    for (const item of skuCatalog) {
      set.add(item.product_name);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [skuCatalog]);

  const firstProduct = productNames[0] ?? "";
  const firstSku = useMemo(
    () => skuCatalog.find((s) => s.product_name === firstProduct)?.id ?? "",
    [skuCatalog, firstProduct]
  );

  const [rows, setRows] = useState<ManualRow[]>([
    { productName: firstProduct, variantId: firstSku, quantity: "" },
  ]);
  const [destination, setDestination] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    sessionCode: string;
    totalQty: number;
    count: number;
  } | null>(null);

  function getSkusForProduct(productName: string) {
    return skuCatalog.filter((s) => s.product_name === productName);
  }

  function handleProductChange(idx: number, nextProduct: string) {
    const skus = getSkusForProduct(nextProduct);
    setRows((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              productName: nextProduct,
              variantId: skus[0]?.id ?? "",
            }
          : row
      )
    );
  }

  function handleAddRow() {
    setRows((prev) => {
      const last = prev[prev.length - 1];
      const targetProd = last?.productName || productNames[0] || "";
      const targetVar = last?.variantId || getSkusForProduct(targetProd)[0]?.id || "";
      return [...prev, { productName: targetProd, variantId: targetVar, quantity: "" }];
    });
  }

  function handleRequestSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessInfo(null);

    const validRows = rows
      .filter((r) => r.variantId && Number(r.quantity) > 0)
      .map((r) => ({ ...r, qtyNum: Number(r.quantity) }));
    if (validRows.length === 0) {
      setError("Pilih minimal 1 produk & SKU dengan jumlah keluar > 0.");
      return;
    }

    // Validate combined quantity per SKU against available stock
    const sumByVariant = new Map<string, number>();
    for (const r of validRows) {
      sumByVariant.set(
        r.variantId,
        (sumByVariant.get(r.variantId) ?? 0) + r.qtyNum
      );
    }

    for (const [variantId, totalReq] of sumByVariant.entries()) {
      const info = skuCatalog.find((s) => s.id === variantId);
      if (!info) {
        setError("Salah satu SKU tidak ditemukan.");
        return;
      }
      if (totalReq > info.available_qty) {
        setError(
          `Stok ${info.sku} tidak mencukupi (tersedia ${info.available_qty} pcs, diminta ${totalReq} pcs).`
        );
        return;
      }
    }

    setConfirmOpen(true);
  }

  async function executeSubmit() {
    setConfirmOpen(false);
    const validRows = rows
      .filter((r) => r.variantId && Number(r.quantity) > 0)
      .map((r) => ({ ...r, qtyNum: Number(r.quantity) }));

    setSubmitting(true);
    try {
      const res = await fetch("/api/outbound/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          destination: destination || null,
          notes: notes || null,
          items: validRows.map((r) => ({
            variant_id: r.variantId,
            quantity: r.qtyNum,
          })),
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Gagal memproses Stock Out manual.");
        return;
      }

      setSuccessInfo({
        sessionCode: json.session_code,
        totalQty: json.total_qty,
        count: (json.items ?? []).length,
      });

      if (onStockUpdated && Array.isArray(json.items)) {
        onStockUpdated(json.items);
      }

      setDestination("");
      setNotes("");
      setRows([{ productName: firstProduct, variantId: firstSku, quantity: "" }]);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  const totalItemsQty = rows.reduce(
    (acc, r) => acc + (Number.isFinite(Number(r.quantity)) && Number(r.quantity) > 0 ? Number(r.quantity) : 0),
    0
  );

  return (
    <form
      onSubmit={handleRequestSubmit}
      className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ArrowUpRight className="h-4 w-4 text-amber-600" />
            Stock Out Manual (Multi-Produk &amp; SKU)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Pilih produk, pilih SKU, masukkan jumlah barang keluar, lalu klik{" "}
            <strong>Kirim / Selesai</strong>.
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {successInfo && (
        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3 py-2.5 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>
            Stock Out berhasil dicatat (<strong className="font-mono">{successInfo.sessionCode}</strong>):{" "}
            <strong>{successInfo.totalQty} pcs</strong> dari{" "}
            <strong>{successInfo.count} SKU</strong> telah dikurangi.
          </span>
        </div>
      )}

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Daftar Produk &amp; SKU Keluar ({rows.length})
          </label>
          <button
            type="button"
            onClick={handleAddRow}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Produk &amp; SKU Lainnya
          </button>
        </div>

        {rows.map((row, idx) => {
          const productSkus = getSkusForProduct(row.productName);
          const selectedVariant = skuCatalog.find((s) => s.id === row.variantId);
          const available = selectedVariant?.available_qty ?? 0;
          const qtyNum = Number(row.quantity || 0);
          const remaining = available - qtyNum;
          const overStock = qtyNum > available;

          return (
            <div
              key={idx}
              className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                {/* 1. Pilih Produk */}
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Produk
                  </label>
                  <select
                    required
                    value={row.productName}
                    onChange={(e) => handleProductChange(idx, e.target.value)}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {productNames.length === 0 && (
                      <option value="">Tidak ada produk aktif</option>
                    )}
                    {productNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 2. Pilih SKU */}
                <div className={rows.length > 1 ? "sm:col-span-5" : "sm:col-span-6"}>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                    SKU / Varian
                  </label>
                  <select
                    required
                    value={row.variantId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRows((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, variantId: val } : r
                        )
                      );
                    }}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                  >
                    {productSkus.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.sku} — {v.color}/{v.size} (Stok: {v.available_qty} pcs)
                      </option>
                    ))}
                  </select>
                </div>

                {/* 3. Ketik Keluar Berapa */}
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Keluar (pcs)
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    placeholder="Qty"
                    value={row.quantity}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRows((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, quantity: val } : r
                        )
                      );
                    }}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                {/* Remove button */}
                {rows.length > 1 && (
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setRows((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label="Hapus baris"
                      className="h-9 w-9 inline-flex items-center justify-center text-red-500 hover:text-red-700 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              {selectedVariant && (
                <div className="flex flex-wrap items-center justify-between text-[11px] px-1">
                  <span className="text-slate-500">
                    Stok tersedia:{" "}
                    <strong className="text-slate-800 dark:text-slate-200">
                      {available} pcs
                    </strong>
                  </span>
                  <span
                    className={
                      overStock
                        ? "font-semibold text-red-600 dark:text-red-400"
                        : "text-slate-500"
                    }
                  >
                    {overStock
                      ? `Melebihi stok tersedia (${available} pcs)!`
                      : `Sisa setelah keluar: ${remaining} pcs`}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Tujuan / Ekspedisi (opsional)
          </label>
          <input
            type="text"
            placeholder="Contoh: Shopee, J&T, Reseller Bandung"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Catatan (opsional)
          </label>
          <input
            type="text"
            placeholder="No. resi / keterangan tambahan"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
        <p className="text-xs text-slate-500">
          Total keluar:{" "}
          <strong className="text-slate-900 dark:text-slate-100">
            {totalItemsQty.toLocaleString("id-ID")} pcs
          </strong>{" "}
          ({rows.length} baris)
        </p>
        <button
          type="submit"
          disabled={submitting || skuCatalog.length === 0}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white px-5 py-2.5 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 transition-colors"
        >
          <Send className="h-4 w-4" />
          {submitting ? "Memproses..." : "Kirim / Selesai"}
        </button>
      </div>

      <ConfirmActionDialog
        open={confirmOpen}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={executeSubmit}
        loading={submitting}
        title="Konfirmasi Stock Out?"
        description={`Keluarkan total ${totalItemsQty.toLocaleString("id-ID")} pcs (${rows.filter((r) => r.variantId && Number(r.quantity) > 0).length} baris SKU) dari stok gudang?`}
        confirmLabel="Ya, Keluarkan Stok"
      />
    </form>
  );
}
