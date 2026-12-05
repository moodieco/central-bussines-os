"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowDownLeft, CheckCircle2, ExternalLink, Plus, Trash2 } from "lucide-react";
import { formatDateTime, formatIDR } from "@/lib/core/format";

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

interface ItemRow {
  variant_id: string;
  quantity: number;
}

export function StockInForm({
  variants: initialVariants,
  recentTransactions: initialRecent,
}: {
  variants: VariantOption[];
  recentTransactions: RecentStockIn[];
}) {
  const [variants, setVariants] = useState<VariantOption[]>(initialVariants);
  const [recent, setRecent] = useState<RecentStockIn[]>(initialRecent);
  const [supplier, setSupplier] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<ItemRow[]>([
    { variant_id: initialVariants[0]?.id ?? "", quantity: 1 },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successRef, setSuccessRef] = useState<string | null>(null);

  async function refreshData() {
    const [varRes, txRes] = await Promise.all([
      fetch("/api/variants"),
      fetch("/api/stock-in"),
    ]);

    if (varRes.ok) {
      const vj = await varRes.json();
      const mapped: VariantOption[] = (vj.variants ?? [])
        .filter((v: { is_active: boolean }) => v.is_active)
        .map(
          (v: {
            id: string;
            sku: string;
            color: string;
            size: string;
            products: { name: string } | { name: string }[] | null;
            inventory_balances:
              | { available_qty: number }
              | { available_qty: number }[]
              | null;
          }) => {
            const p = Array.isArray(v.products) ? v.products[0] : v.products;
            const b = Array.isArray(v.inventory_balances)
              ? v.inventory_balances[0]
              : v.inventory_balances;
            return {
              id: v.id,
              sku: v.sku,
              color: v.color,
              size: v.size,
              product_name: p?.name ?? "Produk",
              available_qty: b?.available_qty ?? 0,
            };
          }
        );
      setVariants(mapped);
    }

    if (txRes.ok) {
      const tj = await txRes.json();
      const mappedTx: RecentStockIn[] = (tj.transactions ?? []).map(
        (t: {
          id: string;
          reference_no: string;
          supplier_or_source: string | null;
          notes: string | null;
          created_at: string;
          profiles: { full_name: string } | { full_name: string }[] | null;
          stock_in_items: {
            quantity: number;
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
          }[];
        }) => {
          const prof = Array.isArray(t.profiles) ? t.profiles[0] : t.profiles;
          return {
            id: t.id,
            reference_no: t.reference_no,
            supplier_or_source: t.supplier_or_source,
            notes: t.notes,
            created_at: t.created_at,
            user_name: prof?.full_name ?? "-",
            items: (t.stock_in_items ?? []).map((it) => {
              const pv = Array.isArray(it.product_variants)
                ? it.product_variants[0]
                : it.product_variants;
              const prod = pv
                ? Array.isArray(pv.products)
                  ? pv.products[0]
                  : pv.products
                : null;
              return {
                sku: pv?.sku ?? "-",
                product_name: prod?.name ?? "Produk",
                quantity: it.quantity,
              };
            }),
          };
        }
      );
      setRecent(mappedTx);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessRef(null);
    setSubmitting(true);

    try {
      const validItems = items.filter((i) => i.variant_id && i.quantity > 0);
      if (validItems.length === 0) {
        setError("Pilih minimal 1 SKU dan masukkan jumlah masuk (> 0).");
        return;
      }

      const res = await fetch("/api/stock-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplier_or_source: supplier || null,
          notes: notes || null,
          items: validItems,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Gagal mencatat Stock In");
        return;
      }

      setSuccessRef(json.result?.reference_no ?? "Berhasil");
      setSupplier("");
      setNotes("");
      setItems([{ variant_id: variants[0]?.id ?? "", quantity: 1 }]);
      await refreshData();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">
          Stock In — Barang Masuk
        </h1>
        <p className="text-sm text-slate-500">
          Catat barang masuk ke gudang. Stok bertambah otomatis dan tercatat di
          Stock Movement Ledger.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Form Stock In */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-3 bg-white rounded-xl border border-slate-200 p-6 space-y-5"
        >
          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          {successRef && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-sm text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Stock In berhasil dicatat dengan referensi{" "}
                <strong className="font-mono">{successRef}</strong>.
              </span>
            </div>
          )}

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Daftar Barang Masuk
              </label>
              <button
                type="button"
                onClick={() =>
                  setItems([
                    ...items,
                    { variant_id: variants[0]?.id ?? "", quantity: 1 },
                  ])
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Baris SKU
              </button>
            </div>

            {items.map((row, idx) => {
              const selected = variants.find((v) => v.id === row.variant_id);
              const projected =
                (selected?.available_qty ?? 0) + (row.quantity || 0);

              return (
                <div
                  key={idx}
                  className="p-3 rounded-lg bg-slate-50 border border-slate-200/70 space-y-2"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <select
                      required
                      value={row.variant_id}
                      onChange={(e) => {
                        const next = [...items];
                        next[idx].variant_id = e.target.value;
                        setItems(next);
                      }}
                      className="sm:col-span-8 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      {variants.length === 0 ? (
                        <option value="">Belum ada SKU aktif</option>
                      ) : (
                        variants.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.sku} — {v.product_name} ({v.color}/{v.size}) ·
                            Stok: {v.available_qty}
                          </option>
                        ))
                      )}
                    </select>

                    <input
                      type="number"
                      min={1}
                      required
                      value={row.quantity}
                      onChange={(e) => {
                        const next = [...items];
                        next[idx].quantity = Math.max(
                          1,
                          Number(e.target.value) || 1
                        );
                        setItems(next);
                      }}
                      className="sm:col-span-3 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
                      placeholder="Qty"
                    />

                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setItems(items.filter((_, i) => i !== idx))
                        }
                        className="sm:col-span-1 text-red-500 hover:text-red-700 flex justify-center"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {selected && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <p className="text-slate-500">
                        Stok saat ini:{" "}
                        <strong className="text-slate-800">
                          {selected.available_qty} pcs
                        </strong>{" "}
                        → Setelah masuk:{" "}
                        <strong className="text-emerald-700">
                          {projected} pcs
                        </strong>
                        {selected.has_hpp !== false && selected.latest_hpp ? (
                          <span className="ml-2 text-muted-foreground">
                            · HPP: <strong className="text-foreground">{formatIDR(selected.latest_hpp)}</strong>
                          </span>
                        ) : null}
                      </p>
                      {selected.has_hpp === false && (
                        <Link
                          href={`/finance/hpp?variantId=${selected.id}`}
                          className="inline-flex items-center gap-1 font-medium text-destructive hover:underline"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Belum ada HPP · Input di Finance
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {items.some((i) => {
              const v = variants.find((x) => x.id === i.variant_id);
              return v && v.has_hpp === false;
            }) && (
              <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-xs text-destructive space-y-1.5">
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Stock cannot be added because this product does not have an HPP. Please enter the HPP in Finance first.
                </p>
                <div className="flex flex-wrap gap-2 pt-0.5">
                  {items
                    .map((i) => variants.find((x) => x.id === i.variant_id))
                    .filter((v): v is VariantOption => Boolean(v && v.has_hpp === false))
                    .map((v) => (
                      <Link
                        key={v.id}
                        href={`/finance/hpp?variantId=${v.id}`}
                        className="inline-flex items-center gap-1 rounded-md bg-background px-2 py-1 font-mono font-medium text-foreground border border-border hover:border-primary"
                      >
                        Input HPP {v.sku}
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    ))}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Supplier / Sumber (opsional)
              </label>
              <input
                type="text"
                placeholder="Produksi internal / Konveksi A"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Catatan (opsional)
              </label>
              <input
                type="text"
                placeholder="Batch produksi November"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || variants.length === 0}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 text-white py-2.5 text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
          >
            <ArrowDownLeft className="h-4 w-4" />
            {submitting ? "Memproses..." : "Confirm Stock In"}
          </button>
        </form>

        {/* Recent Stock In History */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Riwayat Stock In Terbaru
          </h2>
          {recent.length === 0 ? (
            <p className="text-sm text-slate-500">
              Belum ada transaksi barang masuk.
            </p>
          ) : (
            <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
              {recent.map((tx) => (
                <div
                  key={tx.id}
                  className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-slate-900">
                      {tx.reference_no}
                    </span>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {formatDateTime(tx.created_at)}
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    {tx.items.map((it, i) => (
                      <p key={i} className="text-xs text-slate-700">
                        <span className="font-mono font-medium">{it.sku}</span>{" "}
                        · {it.product_name}{" "}
                        <strong className="text-emerald-700">
                          +{it.quantity} pcs
                        </strong>
                      </p>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Oleh: {tx.user_name}
                    {tx.supplier_or_source
                      ? ` · Sumber: ${tx.supplier_or_source}`
                      : ""}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
