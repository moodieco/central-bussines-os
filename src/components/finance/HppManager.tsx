"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Eye, History, Plus, Search, Tags, X } from "lucide-react";
import { formatDate, formatDateTime, formatIDR } from "@/lib/core/format";
import { PageHeader } from "@/components/kit/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface VariantOption {
  id: string;
  sku: string;
  color: string;
  size: string;
  product_name: string;
  product_code?: string;
  category?: string | null;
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
  profiles?: { full_name: string } | { full_name: string }[] | null;
  product_variants?: {
    sku: string;
    color: string;
    size: string;
    products?: { name: string; product_code: string; category?: string | null } | null;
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
  initialVariantId,
}: {
  variants: VariantOption[];
  versions: HppVersionRow[];
  canManage: boolean;
  canApprove: boolean;
  migrationReady: boolean;
  initialVariantId?: string;
}) {
  const router = useRouter();
  const hasInitialVariant = Boolean(
    initialVariantId && variants.some((v) => v.id === initialVariantId)
  );
  const [showForm, setShowForm] = useState(hasInitialVariant);
  const [variantId, setVariantId] = useState(
    hasInitialVariant ? initialVariantId! : variants[0]?.id ?? ""
  );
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

  // HPP Library Filters
  const [tab, setTab] = useState<"library" | "history">("library");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "CONFIGURED" | "MISSING" | "PENDING"
  >("ALL");

  const componentSum =
    (Number(materialCost) || 0) +
    (Number(laborCost) || 0) +
    (Number(overheadCost) || 0);
  const finalUnitCost =
    manualTotal !== "" ? Number(manualTotal) || 0 : componentSum;

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const v of variants) {
      if (v.category) set.add(v.category);
    }
    return Array.from(set).sort();
  }, [variants]);

  const libraryRows = useMemo(() => {
    const latestByVariant = new Map<string, HppVersionRow>();
    const pendingByVariant = new Set<string>();

    for (const ver of versions) {
      if (ver.approval_status === "PENDING") {
        pendingByVariant.add(ver.variant_id);
      }
      const existing = latestByVariant.get(ver.variant_id);
      if (!existing && ver.approval_status === "APPROVED") {
        latestByVariant.set(ver.variant_id, ver);
      }
    }

    return variants
      .map((v) => {
        const latest = latestByVariant.get(v.id) ?? null;
        const hasPending = pendingByVariant.has(v.id);
        const status: "CONFIGURED" | "MISSING" | "PENDING" = latest
          ? "CONFIGURED"
          : hasPending
            ? "PENDING"
            : "MISSING";

        const prof = latest?.profiles
          ? Array.isArray(latest.profiles)
            ? latest.profiles[0]
            : latest.profiles
          : null;

        return {
          ...v,
          latest,
          status,
          updatedBy: prof?.full_name ?? (latest ? "Finance" : "-"),
        };
      })
      .filter((row) => {
        if (categoryFilter && row.category !== categoryFilter) return false;
        if (statusFilter !== "ALL" && row.status !== statusFilter) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          const hay = `${row.product_name} ${row.product_code ?? ""} ${row.sku} ${row.color} ${row.size}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [variants, versions, categoryFilter, statusFilter, search]);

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
      <PageHeader
        title="HPP Library & Cost Management"
        description="Setiap perubahan HPP membuat versi baru (append-only). HPP historis dan biaya batch stok lama tidak pernah tertimpa."
        actions={
          canManage && migrationReady && variants.length > 0 ? (
            <Button size="sm" onClick={() => setShowForm((v) => !v)}>
              <Plus className="h-4 w-4" />
              Input Versi HPP Baru
            </Button>
          ) : undefined
        }
      />

      {!migrationReady && (
        <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-xs text-warning-foreground dark:text-warning">
          Jalankan migrasi{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0011_cost_hpp_inventory_batches.sql
          </code>{" "}
          di Supabase SQL Editor terlebih dahulu.
        </div>
      )}

      {showForm && (
        <Card className="p-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Tags className="h-4 w-4 text-primary" />
                Buat Versi HPP Baru
              </h2>
              <button type="button" onClick={() => setShowForm(false)}>
                <X className="h-4 w-4 text-muted-foreground hover:text-foreground" />
              </button>
            </div>
            {error && (
              <div className="rounded-lg bg-destructive/10 border border-destructive/20 px-3 py-2 text-xs text-destructive">
                {error}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Produk / SKU
                </label>
                <select
                  value={variantId}
                  onChange={(e) => setVariantId(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                >
                  {variants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.sku} — {v.product_name} ({v.color}/{v.size})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Basis Biaya
                </label>
                <select
                  value={costType}
                  onChange={(e) => setCostType(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                >
                  {Object.entries(COST_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Tanggal Berlaku
                </label>
                <input
                  type="date"
                  required
                  value={effectiveDate}
                  onChange={(e) => setEffectiveDate(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Bahan / Material (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={materialCost}
                  onChange={(e) => setMaterialCost(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Tenaga Kerja / Jahit (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={laborCost}
                  onChange={(e) => setLaborCost(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Overhead / Packing (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={overheadCost}
                  onChange={(e) => setOverheadCost(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Total HPP Manual (Opsional)
                </label>
                <input
                  type="number"
                  min={0}
                  placeholder={String(componentSum)}
                  value={manualTotal}
                  onChange={(e) => setManualTotal(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Alasan Perubahan HPP (Wajib)
                </label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Kenaikan harga kain batch Desember"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
              <div className="flex items-center justify-between bg-muted/40 rounded-lg px-4 py-2.5 border border-border">
                <span className="text-xs text-muted-foreground">
                  HPP Versi Baru:
                </span>
                <span className="text-sm font-semibold text-primary tabular-nums">
                  {formatIDR(finalUnitCost)} / unit
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowForm(false)}
              >
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Menyimpan..." : "Simpan Versi Baru"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Tabs + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-border bg-card p-1">
          <button
            type="button"
            onClick={() => setTab("library")}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === "library"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            HPP Library ({variants.length} SKU)
          </button>
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === "history"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Semua Riwayat Versi ({versions.length})
          </button>
        </div>

        {tab === "library" && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari produk, kode, SKU..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-input bg-card text-xs w-52"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs"
            >
              <option value="">Semua Kategori</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(
                  e.target.value as "ALL" | "CONFIGURED" | "MISSING" | "PENDING"
                )
              }
              className="rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs"
            >
              <option value="ALL">Semua Status</option>
              <option value="CONFIGURED">Configured</option>
              <option value="MISSING">Missing HPP</option>
              <option value="PENDING">Pending Approval</option>
            </select>
          </div>
        )}
      </div>

      {tab === "library" ? (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Produk</TableHead>
                <TableHead>Kode Produk</TableHead>
                <TableHead>SKU / Varian</TableHead>
                <TableHead className="text-right">Latest HPP</TableHead>
                <TableHead>Effective Date</TableHead>
                <TableHead>Last Updated</TableHead>
                <TableHead>Updated By</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {libraryRows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={9}
                    className="py-10 text-center text-xs text-muted-foreground"
                  >
                    Tidak ada SKU yang cocok dengan filter.
                  </TableCell>
                </TableRow>
              ) : (
                libraryRows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="text-xs font-medium text-foreground">
                      {row.product_name}
                      {row.category && (
                        <span className="block text-[11px] text-muted-foreground">
                          {row.category}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {row.product_code || "-"}
                    </TableCell>
                    <TableCell>
                      <span className="font-mono text-xs font-semibold text-foreground block">
                        {row.sku}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {row.color} / {row.size}
                      </span>
                    </TableCell>
                    <TableCell className="text-right font-semibold text-xs tabular-nums">
                      {row.latest ? formatIDR(row.latest.unit_cost) : "-"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground tabular-nums">
                      {row.latest ? formatDate(row.latest.effective_date) : "-"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground tabular-nums">
                      {row.latest ? formatDateTime(row.latest.created_at) : "-"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {row.updatedBy}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          row.status === "CONFIGURED"
                            ? "success"
                            : row.status === "PENDING"
                              ? "warning"
                              : "destructive"
                        }
                      >
                        {row.status === "CONFIGURED"
                          ? "Configured"
                          : row.status === "PENDING"
                            ? "Pending"
                            : "Missing HPP"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap space-x-1.5">
                      {canManage && (
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => {
                            setVariantId(row.id);
                            setShowForm(true);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        >
                          <Plus className="h-3 w-3" />
                          {row.latest ? "Update HPP" : "Set HPP"}
                        </Button>
                      )}
                      <Link
                        href={`/finance/hpp/${row.id}`}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs font-medium text-foreground hover:bg-muted"
                      >
                        <Eye className="h-3 w-3" />
                        Detail
                      </Link>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="px-5 py-4 border-b border-border/70 flex items-center gap-2">
            <History className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold text-foreground">
              Riwayat Versi HPP (Append-Only)
            </h2>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>SKU</TableHead>
                <TableHead>Versi</TableHead>
                <TableHead>Basis</TableHead>
                <TableHead>Berlaku</TableHead>
                <TableHead>Alasan Perubahan</TableHead>
                <TableHead className="text-right">Unit Cost</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={8}
                    className="py-10 text-center text-xs text-muted-foreground"
                  >
                    Belum ada versi HPP tercatat.
                  </TableCell>
                </TableRow>
              ) : (
                versions.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell>
                      <Link
                        href={`/finance/hpp/${v.variant_id}`}
                        className="font-mono text-xs font-semibold text-foreground hover:underline"
                      >
                        {v.product_variants?.sku ?? "-"}
                      </Link>
                      <span className="block text-[11px] text-muted-foreground">
                        {v.product_variants?.products?.name ?? ""}
                      </span>
                    </TableCell>
                    <TableCell className="text-xs tabular-nums">
                      v{v.version_no}
                      {v.is_current && (
                        <Badge variant="success" className="ml-1.5">
                          Aktif
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {COST_TYPE_LABELS[v.cost_type] ?? v.cost_type}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground tabular-nums">
                      {formatDate(v.effective_date)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground max-w-xs truncate">
                      {v.change_reason}
                    </TableCell>
                    <TableCell className="text-right text-xs font-semibold tabular-nums">
                      {formatIDR(v.unit_cost)}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          v.approval_status === "APPROVED"
                            ? "success"
                            : v.approval_status === "REJECTED"
                              ? "destructive"
                              : "warning"
                        }
                      >
                        {v.approval_status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {canApprove && v.approval_status === "PENDING" && (
                        <div className="inline-flex gap-1">
                          <button
                            onClick={() => handleApproval(v.id, "approve")}
                            className="p-1 rounded bg-success/15 text-success hover:bg-success/25"
                            title="Approve"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleApproval(v.id, "reject")}
                            className="p-1 rounded bg-destructive/15 text-destructive hover:bg-destructive/25"
                            title="Reject"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
