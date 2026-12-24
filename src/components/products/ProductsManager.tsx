"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  GripVertical,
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
import { MotionModal } from "@/components/motion/MotionPrimitives";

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
  const [dragProductId, setDragProductId] = useState<string | null>(null);
  const [dragOverProductId, setDragOverProductId] = useState<string | null>(null);
  const [holdReadyId, setHoldReadyId] = useState<string | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const preDragCollapsedRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("cbos-products-order-v1");
      if (!raw) return;
      const savedIds = JSON.parse(raw) as string[];
      if (!Array.isArray(savedIds) || savedIds.length === 0) return;
      const idxMap = new Map(savedIds.map((id, idx) => [id, idx]));
      setProducts((prev) =>
        [...prev].sort((a, b) => {
          const ia = idxMap.get(a.id) ?? Number.MAX_SAFE_INTEGER;
          const ib = idxMap.get(b.id) ?? Number.MAX_SAFE_INTEGER;
          return ia - ib;
        })
      );
    } catch {
      // ignore localStorage errors
    }
  }, []);

  function persistProductOrder(nextList: ProductRow[]) {
    try {
      localStorage.setItem("cbos-products-order-v1", JSON.stringify(nextList.map((p) => p.id)));
    } catch {
      // ignore
    }
  }

  function startHold(productId: string) {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = setTimeout(() => {
      setHoldReadyId(productId);
    }, 220);
  }

  function cancelHold() {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
  }

  function reorderProducts(fromId: string, toId: string) {
    if (!fromId || !toId || fromId === toId) return;
    setProducts((prev) => {
      const fromIdx = prev.findIndex((p) => p.id === fromId);
      const toIdx = prev.findIndex((p) => p.id === toId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      persistProductOrder(copy);
      return copy;
    });
  }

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
  const [productName, setProductName] = useState("");
  const [category, setCategory] = useState("");
  const [colors, setColors] = useState<string[]>([""]);
  const [minThreshold, setMinThreshold] = useState("");
  const [selectedSizes, setSelectedSizes] = useState<string[]>([]);
  const [sizeMode, setSizeMode] = useState<"letter" | "number">("letter");
  const [customSize, setCustomSize] = useState("");
  const colorInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const pendingColorFocusIdx = useRef<number | null>(null);

  useEffect(() => {
    if (pendingColorFocusIdx.current !== null) {
      const target = colorInputRefs.current[pendingColorFocusIdx.current];
      pendingColorFocusIdx.current = null;
      if (target) target.focus();
    }
  }, [colors.length]);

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

  function toggleCreateSize(size: string) {
    setSelectedSizes((prev) =>
      prev.includes(size) ? prev.filter((s) => s !== size) : [...prev, size]
    );
  }

  function handleAddCreateCustomSize() {
    const cleaned = customSize.trim().toUpperCase();
    if (!cleaned) return;
    if (!selectedSizes.includes(cleaned)) {
      setSelectedSizes((prev) => [...prev, cleaned]);
    }
    setCustomSize("");
  }

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    const cleanColors = Array.from(
      new Set(colors.map((c) => c.trim()).filter(Boolean))
    );
    if (cleanColors.length === 0) {
      setError("Isi minimal 1 warna terlebih dahulu.");
      return;
    }
    if (selectedSizes.length === 0) {
      setError("Pilih minimal 1 ukuran (size) terlebih dahulu.");
      return;
    }
    setError(null);
    setSaving(true);

    const generatedVariants = cleanColors.flatMap((clr) =>
      selectedSizes.map((sz) => ({
        sku: "",
        color: clr,
        size: sz,
        min_stock_threshold: Math.max(0, Number(minThreshold) || 0),
      }))
    );

    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: productName,
          category: category || null,
          variants: generatedVariants,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Gagal menyimpan produk");
        return;
      }
      setShowCreateModal(false);
      setProductName("");
      setCategory("");
      setColors([""]);
      setMinThreshold("");
      setSelectedSizes([]);
      setCustomSize("");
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
              href="/production/products/archived"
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
              Tambah Produk
            </Button>
          </>
        }
      />

      {products.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-muted-foreground">
            Belum ada produk aktif. Klik{" "}
            <strong>Tambah Produk</strong> untuk memulai.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {products.map((product) => {
            const isCollapsed = collapsedIds.has(product.id);
            const isDragging = dragProductId === product.id;
            const isDropTarget = dragOverProductId === product.id && dragProductId !== product.id;
            const isHoldReady = holdReadyId === product.id;
            return (
            <Card
              key={product.id}
              draggable
              onDragStart={(e) => {
                preDragCollapsedRef.current = new Set(collapsedIds);
                setCollapsedIds(new Set(products.map((p) => p.id)));
                setDragProductId(product.id);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOverProductId !== product.id) setDragOverProductId(product.id);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragProductId) reorderProducts(dragProductId, product.id);
                if (preDragCollapsedRef.current) {
                  setCollapsedIds(preDragCollapsedRef.current);
                  preDragCollapsedRef.current = null;
                }
                setDragProductId(null);
                setDragOverProductId(null);
                setHoldReadyId(null);
              }}
              onDragEnd={() => {
                if (preDragCollapsedRef.current) {
                  setCollapsedIds(preDragCollapsedRef.current);
                  preDragCollapsedRef.current = null;
                }
                setDragProductId(null);
                setDragOverProductId(null);
                setHoldReadyId(null);
              }}
              className={`overflow-hidden transition-all ${
                isDropTarget ? "ring-2 ring-primary border-primary" : ""
              } ${isDragging ? "opacity-60" : ""} ${isHoldReady ? "shadow-md ring-1 ring-primary/40" : ""}`}
            >
              <div
                className={`px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-muted/40 ${
                  !isCollapsed ? "border-b border-border/70" : ""
                }`}
              >
                <span
                  onPointerDown={() => startHold(product.id)}
                  onPointerUp={cancelHold}
                  onPointerLeave={cancelHold}
                  title="Tekan & tahan lalu geser untuk mengurutkan produk"
                  className="cursor-grab active:cursor-grabbing p-1 rounded text-muted-foreground hover:text-foreground shrink-0"
                >
                  <GripVertical className="h-4 w-4" />
                </span>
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
                <div className="min-w-[850px] text-sm">
                  <div className="grid grid-cols-[minmax(160px,1.5fr)_minmax(100px,1fr)_minmax(80px,0.7fr)_minmax(100px,0.9fr)_minmax(100px,0.9fr)_minmax(105px,0.9fr)_minmax(200px,1.4fr)] items-center bg-slate-50/40 text-xs text-slate-500 border-b border-slate-100">
                    <div className="text-left font-medium px-5 py-2.5">SKU</div>
                    <div className="text-left font-medium px-5 py-2.5">Warna</div>
                    <div className="text-left font-medium px-5 py-2.5">Size</div>
                    <div className="text-right font-medium px-5 py-2.5">Available</div>
                    <div className="text-right font-medium px-5 py-2.5">Min. Stok</div>
                    <div className="text-left font-medium px-5 py-2.5">Status</div>
                    <div className="text-right font-medium px-5 py-2.5">Aksi</div>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {product.product_variants.map((v) => (
                      <div
                        key={v.id}
                        className="grid grid-cols-[minmax(160px,1.5fr)_minmax(100px,1fr)_minmax(80px,0.7fr)_minmax(100px,0.9fr)_minmax(100px,0.9fr)_minmax(105px,0.9fr)_minmax(200px,1.4fr)] items-center hover:bg-slate-50/50"
                      >
                        <div className="px-5 py-3 font-mono text-xs font-semibold text-slate-900 min-w-0">
                          <Link
                            href={`/inventory/${encodeURIComponent(v.sku)}`}
                            className="block truncate hover:underline"
                            title={v.sku}
                          >
                            {v.sku}
                          </Link>
                        </div>
                        <div className="px-5 py-3 text-slate-700 truncate" title={v.color}>{v.color}</div>
                        <div className="px-5 py-3 text-slate-700 truncate" title={v.size}>{v.size}</div>
                        <div className="px-5 py-3 text-right font-medium text-slate-900 tabular-nums whitespace-nowrap">
                          {getQty(v.inventory_balances)} pcs
                        </div>
                        <div className="px-5 py-3 text-right text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {v.min_stock_threshold} pcs
                        </div>
                        <div className="px-5 py-3">
                          {v.is_active ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full whitespace-nowrap">
                              <CheckCircle2 className="h-3 w-3" />
                              Active
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full whitespace-nowrap">
                              <Archive className="h-3 w-3" />
                              Archived
                            </span>
                          )}
                        </div>
                        <div className="px-5 py-3 text-right whitespace-nowrap flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => openEditModal(product.name, v)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 px-2 py-1 rounded border border-slate-200"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <Link
                            href={`/production/products/qr-labels?sku=${encodeURIComponent(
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
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              )}
            </Card>
            );
          })}
        </div>
      )}

      {/* Modal: Create Product */}
      <MotionModal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        maxWidthClass="max-w-2xl"
      >
        <div className="p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-border">
              <div>
                <h3 className="text-lg font-heading font-semibold text-foreground">
                  Tambah Produk
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Buat 1 produk baru dan tambahkan varian warna beserta ukurannya.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {error && (
              <div className="mb-4 rounded-xl bg-destructive/10 border border-destructive/30 px-3.5 py-2.5 text-xs text-destructive">
                {error}
              </div>
            )}

            <form onSubmit={handleCreateProduct} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">
                    Nama Produk
                  </label>
                  <input
                    required
                    placeholder="T-Shirt Basic"
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">
                    Kategori (opsional)
                  </label>
                  <input
                    placeholder="Apparel / Atasan"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-3">
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-foreground">
                    Warna
                  </label>
                  {colors.map((clr, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        ref={(el) => {
                          colorInputRefs.current[idx] = el;
                        }}
                        required={idx === 0}
                        placeholder={`Warna ${idx + 1} (contoh: Hitam, Navy, Putih)`}
                        value={clr}
                        onChange={(e) => {
                          const val = e.target.value;
                          setColors((prev) =>
                            prev.map((c, i) => (i === idx ? val : c))
                          );
                        }}
                        className="flex-1 h-9 rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      {colors.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setColors((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="h-9 w-9 rounded-lg border border-input bg-background text-muted-foreground hover:text-destructive flex items-center justify-center shrink-0"
                          aria-label="Hapus warna"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      pendingColorFocusIdx.current = colors.length;
                      setColors((prev) => [...prev, ""]);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Tambah Warna
                  </Button>
                </div>

                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">
                    Minimal Stock
                  </label>
                  <input
                    type="number"
                    min={0}
                    placeholder="Contoh: 10"
                    value={minThreshold}
                    onChange={(e) => setMinThreshold(e.target.value)}
                    className="w-full sm:w-40 h-9 rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring tabular-nums"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-foreground">
                      Pilih Ukuran (Multi-Size)
                    </span>
                    <div className="inline-flex rounded-lg border border-border bg-background p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setSizeMode("letter")}
                        className={`px-2 py-0.5 rounded-md font-medium transition-colors ${
                          sizeMode === "letter"
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Huruf (XS–3XL)
                      </button>
                      <button
                        type="button"
                        onClick={() => setSizeMode("number")}
                        className={`px-2 py-0.5 rounded-md font-medium transition-colors ${
                          sizeMode === "number"
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Angka (27–44)
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(sizeMode === "letter"
                      ? ["XS", "S", "M", "L", "XL", "XXL", "3XL"]
                      : ["27", "28", "29", "30", "31", "32", "33", "34", "36", "38", "40", "42", "44"]
                    ).map((sz) => {
                      const active = selectedSizes.includes(sz);
                      return (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => toggleCreateSize(sz)}
                          className={`px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                            active
                              ? "bg-primary text-primary-foreground border-primary"
                              : "bg-background text-foreground border-input hover:bg-muted"
                          }`}
                        >
                          {sz}
                        </button>
                      );
                    })}
                    {selectedSizes
                      .filter(
                        (s) =>
                          !["XS", "S", "M", "L", "XL", "XXL", "3XL", "27", "28", "29", "30", "31", "32", "33", "34", "36", "38", "40", "42", "44"].includes(s)
                      )
                      .map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => toggleCreateSize(sz)}
                          className="px-2.5 py-1 rounded-lg border text-xs font-medium bg-primary text-primary-foreground border-primary"
                        >
                          {sz} ×
                        </button>
                      ))}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <input
                      placeholder="Ukuran custom (misal: ALL SIZE)"
                      value={customSize}
                      onChange={(e) => setCustomSize(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddCreateCustomSize();
                        }
                      }}
                      className="flex-1 h-8 rounded-lg border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleAddCreateCustomSize}
                    >
                      + Size
                    </Button>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowCreateModal(false)}
                >
                  Batal
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? "Menyimpan..." : "Simpan Produk"}
                </Button>
              </div>
            </form>
        </div>
      </MotionModal>

      {/* Modal: Add Variants to Existing Product (Bulk Color + Sizes) */}
      <MotionModal
        open={Boolean(addSkuForProduct)}
        onClose={() => setAddSkuForProduct(null)}
        maxWidthClass="max-w-2xl"
      >
        {addSkuForProduct && (
          <div className="p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-border">
              <div>
                <h3 className="text-base font-heading font-semibold text-foreground">
                  Tambah Varian SKU — {addSkuForProduct.name}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Kode produk: <span className="font-mono">{addSkuForProduct.product_code}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddSkuForProduct(null)}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {error && (
              <div className="mb-3 rounded-xl bg-destructive/10 border border-destructive/30 px-3.5 py-2.5 text-xs text-destructive">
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
                  <label className="text-xs font-semibold text-foreground uppercase">
                    Varian yang Akan Ditambahkan ({addVariantsList.length})
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setAddVariantsList([
                        ...addVariantsList,
                        { sku: "", color: "", size: "", min_stock_threshold: 0 },
                      ])
                    }
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    + Baris Manual
                  </button>
                </div>

                {addVariantsList.length === 0 ? (
                  <p className="text-xs text-muted-foreground bg-muted/30 border border-dashed border-border rounded-lg p-3 text-center">
                    Pilih warna dan size di atas untuk menambahkan beberapa SKU sekaligus.
                  </p>
                ) : (
                  addVariantsList.map((v, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 items-center bg-muted/40 border border-border/60 p-2 rounded-lg"
                    >
                      <input
                        required
                        placeholder="SKU"
                        value={v.sku}
                        onChange={(e) => {
                          const sku = e.target.value;
                          setAddVariantsList((prev) => prev.map((row, i) => (i === idx ? { ...row, sku } : row)));
                        }}
                        className="col-span-4 h-8 rounded-md border border-input bg-background px-2 text-xs font-mono text-foreground"
                      />
                      <input
                        required
                        placeholder="Warna"
                        value={v.color}
                        onChange={(e) => {
                          const color = e.target.value;
                          setAddVariantsList((prev) => prev.map((row, i) => (i === idx ? { ...row, color } : row)));
                        }}
                        className="col-span-3 h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                      />
                      <input
                        required
                        placeholder="Size"
                        value={v.size}
                        onChange={(e) => {
                          const size = e.target.value;
                          setAddVariantsList((prev) => prev.map((row, i) => (i === idx ? { ...row, size } : row)));
                        }}
                        className="col-span-2 h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                      />
                      <input
                        type="number"
                        min={0}
                        placeholder="Min"
                        value={v.min_stock_threshold === 0 ? "" : v.min_stock_threshold}
                        onChange={(e) => {
                          const min_stock_threshold = e.target.value === "" ? 0 : Number(e.target.value);
                          setAddVariantsList((prev) => prev.map((row, i) => (i === idx ? { ...row, min_stock_threshold } : row)));
                        }}
                        className="col-span-2 h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setAddVariantsList(addVariantsList.filter((_, i) => i !== idx))
                        }
                        className="col-span-1 text-destructive hover:opacity-80 flex justify-center"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAddSkuForProduct(null)}
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  disabled={saving || addVariantsList.length === 0}
                >
                  {saving
                    ? "Menyimpan..."
                    : `Simpan ${addVariantsList.length} SKU`}
                </Button>
              </div>
            </form>
          </div>
        )}
      </MotionModal>

      {/* Modal: Edit Variant SKU */}
      <MotionModal
        open={Boolean(editingVariant)}
        onClose={() => setEditingVariant(null)}
        maxWidthClass="max-w-md"
      >
        {editingVariant && (
          <div className="p-6">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-border">
              <div>
                <h3 className="text-base font-heading font-semibold text-foreground">
                  Edit Varian SKU
                </h3>
                <p className="text-xs text-muted-foreground">
                  {editingVariant.productName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingVariant(null)}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {error && (
              <div className="mb-3 rounded-xl bg-destructive/10 border border-destructive/30 px-3.5 py-2.5 text-xs text-destructive">
                {error}
              </div>
            )}

            <form onSubmit={handleUpdateVariant} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-foreground mb-1">
                  Kode SKU
                </label>
                <input
                  required
                  value={editSku}
                  onChange={(e) => setEditSku(e.target.value)}
                  className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">
                    Warna
                  </label>
                  <input
                    required
                    value={editColor}
                    onChange={(e) => setEditColor(e.target.value)}
                    className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">
                    Size
                  </label>
                  <input
                    required
                    value={editSize}
                    onChange={(e) => setEditSize(e.target.value)}
                    className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-foreground mb-1">
                  Minimum Stock Alert (Threshold)
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={editMinStock}
                  onChange={(e) => setEditMinStock(Number(e.target.value))}
                  className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring tabular-nums"
                />
              </div>
              <div className="flex items-center justify-between rounded-xl border border-border bg-muted/30 px-3 py-2.5">
                <div>
                  <p className="text-xs font-medium text-foreground">
                    Status SKU Aktif
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    SKU nonaktif tidak muncul di daftar scan &amp; stok masuk
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={editIsActive}
                  onChange={(e) => setEditIsActive(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingVariant(null)}
                >
                  Batal
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? "Menyimpan..." : "Simpan Perubahan"}
                </Button>
              </div>
            </form>
          </div>
        )}
      </MotionModal>
    </div>
  );
}
