"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Pencil,
  Plus,
  Printer,
  Trash2,
  X,
} from "lucide-react";
import { BulkSizePicker, type GeneratedVariantDraft } from "./BulkSizePicker";
import { PageHeader } from "@/components/kit/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

interface VariantRow {
  id: string;
  sku: string;
  color: string;
  size: string;
  min_stock_threshold: number;
  is_active: boolean;
  inventory_balances: { available_qty: number } | { available_qty: number }[] | null;
}

interface ProductRow {
  id: string;
  product_code: string;
  name: string;
  category: string | null;
  is_active: boolean;
  product_variants: VariantRow[];
}

interface VariantDraft {
  sku: string;
  color: string;
  size: string;
  min_stock_threshold: number;
}

function getQty(bal: VariantRow["inventory_balances"]): number {
  if (!bal) return 0;
  if (Array.isArray(bal)) return bal[0]?.available_qty ?? 0;
  return bal.available_qty ?? 0;
}

export function ProductsManager({
  initialProducts,
}: {
  initialProducts: ProductRow[];
}) {
  const [products, setProducts] = useState<ProductRow[]>(initialProducts);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [addSkuForProduct, setAddSkuForProduct] = useState<ProductRow | null>(null);
  const [editingVariant, setEditingVariant] = useState<{
    productName: string;
    variant: VariantRow;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());

  function toggleCollapse(id: string) {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function collapseAll() {
    setCollapsedIds(new Set(products.map((p) => p.id)));
  }

  function expandAll() {
    setCollapsedIds(new Set());
  }

  async function handleArchiveProduct(product: ProductRow) {
    if (!confirm(`Arsipkan produk "${product.name}" (${product.product_code})? Produk tidak akan muncul di daftar aktif, namun riwayat stok & keuangannya tetap tersimpan.`)) {
      return;
    }
    const res = await fetch("/api/products", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: product.id, action: "archive" }),
    });
    if (res.ok) {
      setProducts((prev) => prev.filter((p) => p.id !== product.id));
    } else {
      const json = await res.json().catch(() => null);
      setError(json?.error ?? "Gagal mengarsipkan produk");
    }
  }

  // Create Product Form state
  const [productCode, setProductCode] = useState("");
  const [productName, setProductName] = useState("");
  const [category, setCategory] = useState("");
  const [variants, setVariants] = useState<VariantDraft[]>([]);

  // Add Variants to existing product state (supports bulk!)
  const [addVariantsList, setAddVariantsList] = useState<VariantDraft[]>([]);

  // Edit Variant Form state
  const [editSku, setEditSku] = useState("");
  const [editColor, setEditColor] = useState("");
  const [editSize, setEditSize] = useState("");
  const [editMinStock, setEditMinStock] = useState(10);
  const [editIsActive, setEditIsActive] = useState(true);

  async function refreshProducts() {
    const res = await fetch("/api/products");
    if (res.ok) {
      const json = await res.json();
      setProducts(json.products ?? []);
    }
  }

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    if (variants.length === 0) {
      setError("Tambahkan minimal 1 varian SKU terlebih dahulu.");
      return;
    }
    setError(null);
    setSaving(true);

    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_code: productCode,
          name: productName,
          category: category || null,
          variants,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Gagal menyimpan produk");
        return;
      }
      setShowCreateModal(false);
      setProductCode("");
      setProductName("");
      setCategory("");
      setVariants([]);
      await refreshProducts();
    } finally {
      setSaving(false);
    }
  }

  async function handleAddVariants(e: React.FormEvent) {
    e.preventDefault();
    if (!addSkuForProduct) return;
    if (addVariantsList.length === 0) {
      setError("Pilih minimal 1 ukuran atau tambah baris varian.");
      return;
    }
    setError(null);
    setSaving(true);

    try {
      const res = await fetch("/api/variants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_id: addSkuForProduct.id,
          variants: addVariantsList,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Gagal menambah varian SKU");
        return;
      }
      setAddSkuForProduct(null);
      setAddVariantsList([]);
      await refreshProducts();
    } finally {
      setSaving(false);
    }
  }

  function openEditModal(productName: string, variant: VariantRow) {
    setError(null);
    setEditingVariant({ productName, variant });
    setEditSku(variant.sku);
    setEditColor(variant.color);
    setEditSize(variant.size);
    setEditMinStock(variant.min_stock_threshold);
    setEditIsActive(variant.is_active);
  }

  async function handleUpdateVariant(e: React.FormEvent) {
    e.preventDefault();
    if (!editingVariant) return;
    setError(null);
    setSaving(true);

    try {
      const res = await fetch("/api/variants", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingVariant.variant.id,
          sku: editSku,
          color: editColor,
          size: editSize,
          min_stock_threshold: editMinStock,
          is_active: editIsActive,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Gagal memperbarui varian SKU");
        return;
      }
      setEditingVariant(null);
      await refreshProducts();
    } finally {
      setSaving(false);
    }
  }

  async function toggleVariantStatus(variant: VariantRow) {
    const res = await fetch("/api/variants", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: variant.id, is_active: !variant.is_active }),
    });
    if (res.ok) {
      await refreshProducts();
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Products & SKU"
        description="Master data produk dan varian SKU untuk identitas QR label"
        actions={
          <>
            {products.length > 0 && (
              <div className="flex items-center gap-1.5">
                <Button variant="outline" size="sm" onClick={expandAll}>
                  <ChevronsUpDown className="h-3.5 w-3.5" />
                  Expand All
                </Button>
                <Button variant="outline" size="sm" onClick={collapseAll}>
                  <ChevronsDownUp className="h-3.5 w-3.5" />
                  Minimize All
                </Button>
              </div>
            )}
            <Link
              href="/products/archived"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Archive className="h-3.5 w-3.5" />
              Archived Products
            </Link>
            <Button
              size="sm"
              onClick={() => {
                setError(null);
                setShowCreateModal(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Tambah Produk &amp; SKU
            </Button>
          </>
        }
      />

      {products.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-muted-foreground">
            Belum ada produk aktif. Klik{" "}
            <strong>Tambah Produk &amp; SKU</strong> untuk memulai.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {products.map((product) => {
            const isCollapsed = collapsedIds.has(product.id);
            return (
            <Card key={product.id} className="overflow-hidden">
              <div
                className={`px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-muted/40 ${
                  !isCollapsed ? "border-b border-border/70" : ""
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleCollapse(product.id)}
                  className="flex items-center gap-2.5 text-left min-w-0 flex-1 group"
                >
                  {isCollapsed ? (
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                  )}
                  <Badge variant="outline" className="font-mono text-[11px] shrink-0">
                    {product.product_code}
                  </Badge>
                  <h2 className="text-sm font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                    {product.name}
                  </h2>
                  {!isCollapsed && product.category && (
                    <span className="text-xs text-muted-foreground hidden sm:inline">
                      · {product.category}
                    </span>
                  )}
                  <Badge variant="secondary" className="text-[11px] tabular-nums ml-auto sm:ml-1">
                    {product.product_variants.length} SKU
                  </Badge>
                </button>
                {!isCollapsed && (
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        setError(null);
                        setAddVariantsList([]);
                        setAddSkuForProduct(product);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Varian SKU
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => handleArchiveProduct(product)}
                      title="Arsipkan produk ini"
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      Arsipkan
                    </Button>
                  </div>
                )}
              </div>

              {!isCollapsed && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50/40 text-xs text-slate-500 border-b border-slate-100">
                    <tr>
                      <th className="text-left font-medium px-5 py-2.5">SKU</th>
                      <th className="text-left font-medium px-5 py-2.5">Warna</th>
                      <th className="text-left font-medium px-5 py-2.5">Size</th>
                      <th className="text-right font-medium px-5 py-2.5">
                        Available
                      </th>
                      <th className="text-right font-medium px-5 py-2.5">
                        Min. Stok
                      </th>
                      <th className="text-left font-medium px-5 py-2.5">
                        Status
                      </th>
                      <th className="text-right font-medium px-5 py-2.5">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {product.product_variants.map((v) => (
                      <tr key={v.id} className="hover:bg-slate-50/50">
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900">
                          <Link
                            href={`/inventory/${encodeURIComponent(v.sku)}`}
                            className="hover:underline"
                          >
                            {v.sku}
                          </Link>
                        </td>
                        <td className="px-5 py-3 text-slate-700">{v.color}</td>
                        <td className="px-5 py-3 text-slate-700">{v.size}</td>
                        <td className="px-5 py-3 text-right font-medium text-slate-900">
                          {getQty(v.inventory_balances)} pcs
                        </td>
                        <td className="px-5 py-3 text-right text-xs text-slate-500">
                          {v.min_stock_threshold} pcs
                        </td>
                        <td className="px-5 py-3">
                          {v.is_active ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                              <CheckCircle2 className="h-3 w-3" />
                              Active
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full">
                              <Archive className="h-3 w-3" />
                              Archived
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap space-x-1.5">
                          <button
                            onClick={() => openEditModal(product.name, v)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 px-2 py-1 rounded border border-slate-200"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <Link
                            href={`/products/qr-labels?sku=${encodeURIComponent(
                              v.sku
                            )}`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 px-2 py-1 rounded border border-slate-200"
                          >
                            <Printer className="h-3 w-3" />
                            QR
                          </Link>
                          <button
                            onClick={() => toggleVariantStatus(v)}
                            className="text-xs font-medium text-slate-600 hover:text-slate-900 px-2 py-1 rounded border border-slate-200"
                          >
                            {v.is_active ? "Arsipkan" : "Aktifkan"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              )}
            </Card>
            );
          })}
        </div>
      )}

      {/* Modal: Create Product + Variants */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">
                Tambah Produk &amp; Varian SKU
              </h3>
              <button
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {error && (
              <div className="mb-4 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            )}

            <form onSubmit={handleCreateProduct} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kode Produk
                  </label>
                  <input
                    required
                    placeholder="PROD-001"
                    value={productCode}
                    onChange={(e) => setProductCode(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Produk
                  </label>
                  <input
                    required
                    placeholder="T-Shirt Basic"
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kategori (opsional)
                </label>
                <input
                  placeholder="Apparel / Atasan"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <BulkSizePicker
                productCode={productCode || productName}
                existingVariants={variants}
                onAddVariants={(items: GeneratedVariantDraft[]) =>
                  setVariants((prev) => [...prev, ...items])
                }
              />

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 uppercase">
                    Daftar Varian / SKU ({variants.length})
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setVariants([
                        ...variants,
                        { sku: "", color: "", size: "", min_stock_threshold: 10 },
                      ])
                    }
                    className="text-xs font-medium text-slate-700 hover:text-slate-900"
                  >
                    + Baris Manual
                  </button>
                </div>

                {variants.length === 0 ? (
                  <p className="text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-lg p-3 text-center">
                    Belum ada varian. Gunakan{" "}
                    <strong>Tambah Cepat per Warna &amp; Multi-Size</strong> di
                    atas atau klik <strong>+ Baris Manual</strong>.
                  </p>
                ) : (
                  variants.map((v, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2 rounded-lg"
                    >
                      <input
                        required
                        placeholder="SKU (TS-BLK-L)"
                        value={v.sku}
                        onChange={(e) => {
                          const next = [...variants];
                          next[idx].sku = e.target.value;
                          setVariants(next);
                        }}
                        className="col-span-4 rounded border border-slate-300 px-2 py-1.5 text-xs font-mono"
                      />
                      <input
                        required
                        placeholder="Warna"
                        value={v.color}
                        onChange={(e) => {
                          const next = [...variants];
                          next[idx].color = e.target.value;
                          setVariants(next);
                        }}
                        className="col-span-3 rounded border border-slate-300 px-2 py-1.5 text-xs"
                      />
                      <input
                        required
                        placeholder="Size"
                        value={v.size}
                        onChange={(e) => {
                          const next = [...variants];
                          next[idx].size = e.target.value;
                          setVariants(next);
                        }}
                        className="col-span-2 rounded border border-slate-300 px-2 py-1.5 text-xs"
                      />
                      <input
                        type="number"
                        min={0}
                        placeholder="Min"
                        value={v.min_stock_threshold}
                        onChange={(e) => {
                          const next = [...variants];
                          next[idx].min_stock_threshold = Number(e.target.value);
                          setVariants(next);
                        }}
                        className="col-span-2 rounded border border-slate-300 px-2 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setVariants(variants.filter((_, i) => i !== idx))
                        }
                        className="col-span-1 text-red-500 hover:text-red-700 flex justify-center"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
                >
                  {saving ? "Menyimpan..." : "Simpan Produk"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Variants to Existing Product (Bulk Color + Sizes) */}
      {addSkuForProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Tambah Varian SKU — {addSkuForProduct.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Kode produk: <span className="font-mono">{addSkuForProduct.product_code}</span>
                </p>
              </div>
              <button
                onClick={() => setAddSkuForProduct(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {error && (
              <div className="mb-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            )}

            <form onSubmit={handleAddVariants} className="space-y-4">
              <BulkSizePicker
                productCode={addSkuForProduct.product_code}
                existingVariants={[
                  ...addSkuForProduct.product_variants.map((v) => ({
                    sku: v.sku,
                    color: v.color,
                    size: v.size,
                    min_stock_threshold: v.min_stock_threshold,
                  })),
                  ...addVariantsList,
                ]}
                onAddVariants={(items: GeneratedVariantDraft[]) =>
                  setAddVariantsList((prev) => [...prev, ...items])
                }
              />

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 uppercase">
                    Varian yang Akan Ditambahkan ({addVariantsList.length})
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setAddVariantsList([
                        ...addVariantsList,
                        { sku: "", color: "", size: "", min_stock_threshold: 10 },
                      ])
                    }
                    className="text-xs font-medium text-slate-700 hover:text-slate-900"
                  >
                    + Baris Manual
                  </button>
                </div>

                {addVariantsList.length === 0 ? (
                  <p className="text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-lg p-3 text-center">
                    Pilih warna dan size di atas untuk menambahkan beberapa SKU sekaligus.
                  </p>
                ) : (
                  addVariantsList.map((v, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2 rounded-lg"
                    >
                      <input
                        required
                        placeholder="SKU"
                        value={v.sku}
                        onChange={(e) => {
                          const next = [...addVariantsList];
                          next[idx].sku = e.target.value;
                          setAddVariantsList(next);
                        }}
                        className="col-span-4 rounded border border-slate-300 px-2 py-1.5 text-xs font-mono"
                      />
                      <input
                        required
                        placeholder="Warna"
                        value={v.color}
                        onChange={(e) => {
                          const next = [...addVariantsList];
                          next[idx].color = e.target.value;
                          setAddVariantsList(next);
                        }}
                        className="col-span-3 rounded border border-slate-300 px-2 py-1.5 text-xs"
                      />
                      <input
                        required
                        placeholder="Size"
                        value={v.size}
                        onChange={(e) => {
                          const next = [...addVariantsList];
                          next[idx].size = e.target.value;
                          setAddVariantsList(next);
                        }}
                        className="col-span-2 rounded border border-slate-300 px-2 py-1.5 text-xs"
                      />
                      <input
                        type="number"
                        min={0}
                        placeholder="Min"
                        value={v.min_stock_threshold}
                        onChange={(e) => {
                          const next = [...addVariantsList];
                          next[idx].min_stock_threshold = Number(e.target.value);
                          setAddVariantsList(next);
                        }}
                        className="col-span-2 rounded border border-slate-300 px-2 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setAddVariantsList(addVariantsList.filter((_, i) => i !== idx))
                        }
                        className="col-span-1 text-red-500 hover:text-red-700 flex justify-center"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddSkuForProduct(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving || addVariantsList.length === 0}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
                >
                  {saving
                    ? "Menyimpan..."
                    : `Simpan ${addVariantsList.length} SKU`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Variant SKU */}
      {editingVariant && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Edit Varian SKU
                </h3>
                <p className="text-xs text-slate-500">
                  {editingVariant.productName}
                </p>
              </div>
              <button
                onClick={() => setEditingVariant(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {error && (
              <div className="mb-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            )}

            <form onSubmit={handleUpdateVariant} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kode SKU
                </label>
                <input
                  required
                  value={editSku}
                  onChange={(e) => setEditSku(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Warna
                  </label>
                  <input
                    required
                    value={editColor}
                    onChange={(e) => setEditColor(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Size
                  </label>
                  <input
                    required
                    value={editSize}
                    onChange={(e) => setEditSize(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Minimum Stock Alert (Threshold)
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={editMinStock}
                  onChange={(e) => setEditMinStock(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5">
                <div>
                  <p className="text-xs font-medium text-slate-800">
                    Status SKU Aktif
                  </p>
                  <p className="text-[11px] text-slate-500">
                    SKU nonaktif tidak muncul di daftar scan &amp; stok masuk
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={editIsActive}
                  onChange={(e) => setEditIsActive(e.target.checked)}
                  className="h-4 w-4 accent-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingVariant(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
                >
                  {saving ? "Menyimpan..." : "Simpan Perubahan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
