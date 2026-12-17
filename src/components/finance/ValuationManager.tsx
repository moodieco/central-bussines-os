"use client";

import { Fragment, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Eye,
  History,
  Layers,
  Tag,
  X,
} from "lucide-react";
import { formatDate, formatIDR } from "@/lib/core/format";

interface ProductOption {
  id: string;
  product_code: string;
  name: string;
  category: string;
}

interface VariantOption {
  id: string;
  product_id: string;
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
    id?: string;
    product_id?: string;
    sku: string;
    color: string;
    size: string;
    products?: { id?: string; name: string; product_code?: string } | null;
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

interface HppVersionRow {
  id: string;
  product_id: string | null;
  version_no: number;
  unit_cost: number;
  effective_date: string;
  change_reason: string;
  is_current: boolean;
  created_at: string;
}

type HppSortKey = "product_code" | "name" | "category" | "unit_cost";

export function ValuationManager({
  initialTab = "valuation",
  products,
  variants,
  batches,
  cogsIssues,
  hppVersions,
  canManage,
  migrationReady,
}: {
  initialTab?: "valuation" | "hpp";
  products: ProductOption[];
  variants: VariantOption[];
  batches: BatchRow[];
  cogsIssues: CogsRow[];
  hppVersions: HppVersionRow[];
  canManage: boolean;
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"valuation" | "hpp">(initialTab);
  const [expandedProducts, setExpandedProducts] = useState<Set<string>>(new Set());
  const [expandedSkus, setExpandedSkus] = useState<Set<string>>(new Set());

  // HPP Sorting
  const [hppSortKey, setHppSortKey] = useState<HppSortKey>("name");
  const [hppSortDir, setHppSortDir] = useState<"asc" | "desc">("asc");

  // HPP Product Detail & Update Modal
  const [detailProduct, setDetailProduct] = useState<ProductOption | null>(null);
  const [newHppPrice, setNewHppPrice] = useState("");
  const [newHppReason, setNewHppReason] = useState("");
  const [hppError, setHppError] = useState<string | null>(null);
  const [hppSaving, setHppSaving] = useState(false);

  const totalRemainingUnits = batches.reduce((s, b) => s + Number(b.remaining_qty), 0);
  const totalAssetValue = batches.reduce((s, b) => s + Number(b.remaining_qty) * Number(b.unit_cost), 0);
  const totalCogi = cogsIssues.reduce((s, c) => s + Number(c.total_cost), 0);

  const productHppMap = useMemo(() => {
    const map = new Map<string, { current: HppVersionRow | null; history: HppVersionRow[] }>();
    for (const p of products) {
      map.set(p.id, { current: null, history: [] });
    }
    for (const v of hppVersions) {
      if (!v.product_id) continue;
      const entry = map.get(v.product_id) ?? { current: null, history: [] };
      entry.history.push(v);
      if (v.is_current && !entry.current) {
        entry.current = v;
      }
      map.set(v.product_id, entry);
    }
    for (const entry of map.values()) {
      if (!entry.current && entry.history.length > 0) {
        entry.current = entry.history[0];
      }
    }
    return map;
  }, [products, hppVersions]);

  // Group valuation by Product -> SKU -> Cost Layers (oldest on top)
  const productValuations = useMemo(() => {
    const variantLookup = new Map(variants.map((v) => [v.id, v]));
    const prodInfoLookup = new Map(products.map((p) => [p.id, p]));

    const prodMap = new Map<
      string,
      {
        productId: string;
        productName: string;
        productCode: string;
        qty: number;
        value: number;
        batchCount: number;
        skus: Map<
          string,
          {
            variantId: string;
            sku: string;
            color: string;
            size: string;
            qty: number;
            value: number;
            layers: BatchRow[];
          }
        >;
      }
    >();

    for (const b of batches) {
      if (Number(b.remaining_qty) <= 0) continue;
      const vOpt = variantLookup.get(b.variant_id);
      const pv = b.product_variants;
      const productId = pv?.product_id ?? pv?.products?.id ?? vOpt?.product_id ?? "unknown";
      const pOpt = prodInfoLookup.get(productId);
      const productName = pv?.products?.name ?? vOpt?.product_name ?? pOpt?.name ?? "Produk";
      const productCode = pv?.products?.product_code ?? pOpt?.product_code ?? "";
      const sku = pv?.sku ?? vOpt?.sku ?? b.variant_id;
      const color = pv?.color ?? vOpt?.color ?? "";
      const size = pv?.size ?? vOpt?.size ?? "";

      const prodEntry = prodMap.get(productId) ?? {
        productId,
        productName,
        productCode,
        qty: 0,
        value: 0,
        batchCount: 0,
        skus: new Map(),
      };

      const qty = Number(b.remaining_qty);
      const val = qty * Number(b.unit_cost);
      prodEntry.qty += qty;
      prodEntry.value += val;
      prodEntry.batchCount += 1;

      const skuEntry = prodEntry.skus.get(b.variant_id) ?? {
        variantId: b.variant_id,
        sku,
        color,
        size,
        qty: 0,
        value: 0,
        layers: [],
      };
      skuEntry.qty += qty;
      skuEntry.value += val;
      skuEntry.layers.push(b);
      prodEntry.skus.set(b.variant_id, skuEntry);
      prodMap.set(productId, prodEntry);
    }

    return Array.from(prodMap.values()).map((p) => ({
      ...p,
      skuList: Array.from(p.skus.values()).map((s) => ({
        ...s,
        // Oldest price on top, newer prices below
        layers: [...s.layers].sort(
          (a, b) => new Date(a.received_at).getTime() - new Date(b.received_at).getTime()
        ),
      })),
    }));
  }, [batches, products, variants]);

  const sortedHppProducts = useMemo(() => {
    const dir = hppSortDir === "asc" ? 1 : -1;
    return [...products].sort((a, b) => {
      if (hppSortKey === "unit_cost") {
        const ca = productHppMap.get(a.id)?.current?.unit_cost ?? -1;
        const cb = productHppMap.get(b.id)?.current?.unit_cost ?? -1;
        return (ca - cb) * dir;
      }
      return String(a[hppSortKey] ?? "").localeCompare(String(b[hppSortKey] ?? "")) * dir;
    });
  }, [products, hppSortKey, hppSortDir, productHppMap]);

  function toggleHppSort(key: HppSortKey) {
    if (hppSortKey === key) setHppSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setHppSortKey(key);
      setHppSortDir("asc");
    }
  }

  function HppSortIcon({ col }: { col: HppSortKey }) {
    if (hppSortKey !== col) return <ArrowUpDown className="h-3 w-3 opacity-50" />;
    return hppSortDir === "asc" ? <ArrowUp className="h-3 w-3 text-primary" /> : <ArrowDown className="h-3 w-3 text-primary" />;
  }

  function toggleProduct(id: string) {
    setExpandedProducts((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSku(id: string) {
    setExpandedSkus((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleUpdateProductHpp(e: React.FormEvent) {
    e.preventDefault();
    if (!detailProduct) return;
    setHppSaving(true);
    setHppError(null);
    const res = await fetch("/api/finance/hpp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        product_id: detailProduct.id,
        unit_cost: Number(newHppPrice),
        change_reason: newHppReason.trim() || "Update HPP Produk",
      }),
    });
    const json = await res.json();
    setHppSaving(false);
    if (!res.ok) {
      setHppError(json.error ?? "Gagal memperbarui HPP produk");
      return;
    }
    setNewHppPrice("");
    setNewHppReason("");
    setDetailProduct(null);
    router.refresh();
  }

  const selectedDetailHpp = detailProduct ? productHppMap.get(detailProduct.id) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Inventory Valuation &amp; HPP</h1>
          <p className="text-sm text-muted-foreground">
            Valuasi persediaan per produk &amp; SKU beserta rincian layer harga masuk, dan penetapan HPP per produk.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-border bg-card p-1 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab("valuation")}
              className={`px-3.5 py-1.5 rounded-lg font-semibold transition-colors ${
                activeTab === "valuation"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Inventory Valuation
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("hpp")}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold transition-colors ${
                activeTab === "hpp"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Tag className="h-3.5 w-3.5" />
              HPP
            </button>
          </div>
        </div>
      </div>

      {!migrationReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          Pastikan migrasi Finance &amp; HPP telah dijalankan di Supabase SQL Editor.
        </div>
      )}

      {activeTab === "hpp" ? (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Daftar HPP per Produk ({products.length})</h2>
              <p className="text-xs text-muted-foreground">Klik Detail pada masing-masing produk untuk melihat riwayat atau memperbarui nominal HPP.</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/50 text-muted-foreground border-b border-border">
                <tr>
                  <th className="text-center px-4 py-2.5">
                    <button type="button" onClick={() => toggleHppSort("product_code")} className="inline-flex items-center gap-1 hover:text-foreground">
                      Kode <HppSortIcon col="product_code" />
                    </button>
                  </th>
                  <th className="text-center px-4 py-2.5">
                    <button type="button" onClick={() => toggleHppSort("name")} className="inline-flex items-center gap-1 hover:text-foreground">
                      Nama Produk <HppSortIcon col="name" />
                    </button>
                  </th>
                  <th className="text-center px-4 py-2.5">
                    <button type="button" onClick={() => toggleHppSort("category")} className="inline-flex items-center gap-1 hover:text-foreground">
                      Kategori <HppSortIcon col="category" />
                    </button>
                  </th>
                  <th className="text-center px-4 py-2.5">
                    <button type="button" onClick={() => toggleHppSort("unit_cost")} className="inline-flex items-center gap-1 hover:text-foreground">
                      HPP Aktif <HppSortIcon col="unit_cost" />
                    </button>
                  </th>
                  <th className="text-center px-4 py-2.5">Versi</th>
                  <th className="text-center px-4 py-2.5">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {sortedHppProducts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-muted-foreground">Belum ada master produk aktif.</td>
                  </tr>
                ) : (
                  sortedHppProducts.map((p) => {
                    const info = productHppMap.get(p.id);
                    const cur = info?.current ?? null;
                    return (
                      <tr key={p.id} className="hover:bg-muted/30">
                        <td className="px-4 py-3 text-center font-mono">{p.product_code}</td>
                        <td className="px-4 py-3 text-center font-semibold">{p.name}</td>
                        <td className="px-4 py-3 text-center text-muted-foreground">{p.category}</td>
                        <td className="px-4 py-3 text-center font-mono font-semibold">
                          {cur ? (
                            <span className="text-emerald-600">{formatIDR(cur.unit_cost)}</span>
                          ) : (
                            <span className="text-amber-600 font-normal">Belum diinput</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-center">
                          {cur ? `v${cur.version_no} (${info?.history.length ?? 1} riwayat)` : "-"}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              setDetailProduct(p);
                              setNewHppPrice("");
                              setNewHppReason("");
                              setHppError(null);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border hover:bg-muted font-medium"
                          >
                            <Eye className="h-3.5 w-3.5" /> Detail
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-card rounded-xl border border-border p-5">
              <p className="text-xs font-medium text-muted-foreground">Total Nilai Persediaan</p>
              <p className="text-2xl font-semibold text-foreground mt-1 tabular-nums">{formatIDR(totalAssetValue)}</p>
            </div>
            <div className="bg-card rounded-xl border border-border p-5">
              <p className="text-xs font-medium text-muted-foreground">Total Unit Tersisa (Batch)</p>
              <p className="text-2xl font-semibold text-foreground mt-1 tabular-nums">{totalRemainingUnits.toLocaleString("id-ID")} pcs</p>
            </div>
            <div className="bg-card rounded-xl border border-border p-5">
              <p className="text-xs font-medium text-muted-foreground">Total Cost of Goods Issued (COGI)</p>
              <p className="text-2xl font-semibold text-foreground mt-1 tabular-nums">{formatIDR(totalCogi)}</p>
            </div>
          </div>

          <div className="bg-card rounded-xl border border-border overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-primary" />
                <h2 className="text-sm font-semibold text-foreground">
                  Ringkasan Valuasi per Produk &amp; SKU ({productValuations.length} Produk)
                </h2>
              </div>
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setExpandedProducts(new Set(productValuations.map((p) => p.productId)))}
                  className="px-2.5 py-1 rounded-lg border border-border hover:bg-muted"
                >
                  Expand All
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExpandedProducts(new Set());
                    setExpandedSkus(new Set());
                  }}
                  className="px-2.5 py-1 rounded-lg border border-border hover:bg-muted"
                >
                  Minimize All
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-muted-foreground border-b border-border">
                  <tr>
                    <th className="text-left px-4 py-2.5">Produk / SKU / Layer Harga</th>
                    <th className="text-center px-4 py-2.5">SKU / Batch</th>
                    <th className="text-center px-4 py-2.5">Qty Tersisa</th>
                    <th className="text-right px-4 py-2.5">Harga / Unit (Avg)</th>
                    <th className="text-right px-4 py-2.5">Total Nilai Aset</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {productValuations.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">
                        Belum ada data batch valuasi persediaan aktif.
                      </td>
                    </tr>
                  ) : (
                    productValuations.map((prod) => {
                      const prodOpen = expandedProducts.has(prod.productId);
                      const prodAvg = prod.qty > 0 ? prod.value / prod.qty : 0;
                      return (
                        <Fragment key={prod.productId}>
                          {/* Product Summary Row */}
                          <tr
                            onClick={() => toggleProduct(prod.productId)}
                            className="bg-muted/20 hover:bg-muted/40 cursor-pointer font-semibold"
                          >
                            <td className="px-4 py-3 text-left">
                              <div className="flex items-center gap-2">
                                {prodOpen ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                                <span>{prod.productName}</span>
                                {prod.productCode && (
                                  <span className="font-mono text-[11px] text-muted-foreground font-normal">
                                    ({prod.productCode})
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-center text-muted-foreground">
                              {prod.skuList.length} SKU · {prod.batchCount} layer
                            </td>
                            <td className="px-4 py-3 text-center font-mono tabular-nums">{prod.qty} pcs</td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">{formatIDR(prodAvg)}</td>
                            <td className="px-4 py-3 text-right font-mono text-emerald-600 tabular-nums">{formatIDR(prod.value)}</td>
                          </tr>

                          {/* Expanded SKUs inside Product */}
                          {prodOpen &&
                            prod.skuList.map((skuItem) => {
                              const skuOpen = expandedSkus.has(skuItem.variantId);
                              const skuAvg = skuItem.qty > 0 ? skuItem.value / skuItem.qty : 0;
                              return (
                                <Fragment key={skuItem.variantId}>
                                  <tr
                                    onClick={() => toggleSku(skuItem.variantId)}
                                    className="bg-background hover:bg-muted/20 cursor-pointer"
                                  >
                                    <td className="pl-10 pr-4 py-2.5 text-left">
                                      <div className="flex items-center gap-2">
                                        {skuOpen ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />}
                                        <span className="font-mono font-semibold text-foreground">{skuItem.sku}</span>
                                        <span className="text-muted-foreground">
                                          {skuItem.color}/{skuItem.size}
                                        </span>
                                      </div>
                                    </td>
                                    <td className="px-4 py-2.5 text-center text-muted-foreground">
                                      {skuItem.layers.length} layer harga
                                    </td>
                                    <td className="px-4 py-2.5 text-center font-mono tabular-nums">{skuItem.qty} pcs</td>
                                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatIDR(skuAvg)}</td>
                                    <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">{formatIDR(skuItem.value)}</td>
                                  </tr>

                                  {/* Expanded Cost Layers inside SKU (oldest on top) */}
                                  {skuOpen &&
                                    skuItem.layers.map((layer) => (
                                      <tr key={layer.id} className="bg-muted/10 text-[11px] text-muted-foreground">
                                        <td className="pl-16 pr-4 py-2 text-left">
                                          <span className="font-mono text-foreground">{layer.batch_code}</span> · Masuk {formatDate(layer.received_at)} ({layer.source_type})
                                        </td>
                                        <td className="px-4 py-2 text-center">{layer.cost_basis}</td>
                                        <td className="px-4 py-2 text-center font-mono text-foreground tabular-nums">{layer.remaining_qty} pcs</td>
                                        <td className="px-4 py-2 text-right font-mono text-foreground tabular-nums">{formatIDR(layer.unit_cost)}</td>
                                        <td className="px-4 py-2 text-right font-mono text-foreground tabular-nums">
                                          {formatIDR(Number(layer.remaining_qty) * Number(layer.unit_cost))}
                                        </td>
                                      </tr>
                                    ))}
                                </Fragment>
                              );
                            })}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Product HPP Detail + History + Update Modal */}
      {detailProduct && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-card text-card-foreground rounded-2xl border border-border shadow-xl w-full max-w-lg p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-semibold">{detailProduct.name}</h3>
                <p className="text-xs text-muted-foreground font-mono">
                  {detailProduct.product_code} · {detailProduct.category}
                </p>
              </div>
              <button type="button" onClick={() => setDetailProduct(null)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-muted/40 border border-border flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">HPP Saat Ini (per Produk)</p>
                <p className="text-xl font-bold font-mono text-emerald-600 mt-0.5">
                  {selectedDetailHpp?.current ? formatIDR(selectedDetailHpp.current.unit_cost) : "Belum diinput"}
                </p>
              </div>
              {selectedDetailHpp?.current && (
                <span className="text-xs text-muted-foreground">
                  v{selectedDetailHpp.current.version_no} · {formatDate(selectedDetailHpp.current.effective_date)}
                </span>
              )}
            </div>

            {canManage && (
              <form onSubmit={handleUpdateProductHpp} className="p-3.5 rounded-xl border border-border bg-background space-y-3 text-xs">
                <p className="font-semibold">Update HPP Produk (1 Input Harga)</p>
                {hppError && <p className="text-rose-600">{hppError}</p>}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="number"
                    required
                    min="0"
                    placeholder="Price / HPP (Rp)"
                    value={newHppPrice}
                    onChange={(e) => setNewHppPrice(e.target.value)}
                    className="h-9 rounded-lg border border-input bg-card px-3 text-sm"
                  />
                  <input
                    placeholder="Catatan update (opsional)"
                    value={newHppReason}
                    onChange={(e) => setNewHppReason(e.target.value)}
                    className="h-9 rounded-lg border border-input bg-card px-3 text-sm"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={hppSaving}
                    className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50"
                  >
                    {hppSaving ? "Menyimpan..." : "Update HPP"}
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-2 text-xs">
              <p className="font-semibold flex items-center gap-1.5 text-muted-foreground">
                <History className="h-3.5 w-3.5" /> Riwayat HPP ({selectedDetailHpp?.history.length ?? 0})
              </p>
              {!selectedDetailHpp || selectedDetailHpp.history.length === 0 ? (
                <p className="text-muted-foreground">Belum ada riwayat perubahan HPP.</p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {selectedDetailHpp.history.map((h) => (
                    <div key={h.id} className="flex items-center justify-between p-2.5 rounded-lg border border-border bg-muted/20">
                      <div>
                        <span className="font-semibold">v{h.version_no}</span> ·{" "}
                        <span className="font-mono font-semibold">{formatIDR(h.unit_cost)}</span>
                        <p className="text-[11px] text-muted-foreground">{h.change_reason}</p>
                      </div>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {formatDate(h.effective_date)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
