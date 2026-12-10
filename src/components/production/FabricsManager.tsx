"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Layers, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { PageHeader } from "@/components/kit/page-header";
import { StatCard } from "@/components/kit/stat-card";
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
import { formatDateTime, formatIDR } from "@/lib/core/format";

export interface FabricItem {
  id: string;
  fabric_code: string;
  name: string;
  fabric_type: string;
  color: string;
  unit: string;
  min_stock_threshold: number;
  last_purchase_unit_cost: number;
  is_active: boolean;
  fabric_balances?:
    | {
        available_qty: number;
        reserved_qty: number;
        in_vendor_qty: number;
        consumed_qty: number;
        waste_qty: number;
      }
    | Array<{
        available_qty: number;
        reserved_qty: number;
        in_vendor_qty: number;
        consumed_qty: number;
        waste_qty: number;
      }>
    | null;
}

export interface FabricMovementRow {
  id: string;
  movement_code: string;
  movement_type: string;
  quantity: number;
  available_before: number;
  available_after: number;
  in_vendor_before: number;
  in_vendor_after: number;
  reference_type: string;
  reference_id: string;
  notes: string | null;
  created_at: string;
  fabrics?: { name: string; fabric_code: string; color: string; unit: string } | null;
  profiles?: { full_name: string } | null;
}

export function FabricsManager({
  initialFabrics,
  initialMovements,
  canCreate,
  migrationReady,
}: {
  initialFabrics: FabricItem[];
  initialMovements: FabricMovementRow[];
  canCreate: boolean;
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [fabrics, setFabrics] = useState<FabricItem[]>(initialFabrics);
  const [movements, setMovements] = useState<FabricMovementRow[]>(initialMovements);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<"stock" | "movements">("stock");
  const [showForm, setShowForm] = useState(false);
  const [adjustFabricId, setAdjustFabricId] = useState<string | null>(null);
  const [adjustAction, setAdjustAction] = useState<"RESERVE" | "UNRESERVE" | "WASTE" | "ADJUSTMENT">("WASTE");
  const [adjustQty, setAdjustQty] = useState("");
  const [adjustNotes, setAdjustNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [fabricCode, setFabricCode] = useState("");
  const [fabricType, setFabricType] = useState("Cotton Combed 24s");
  const [color, setColor] = useState("");
  const [unit, setUnit] = useState("meter");
  const [minStock, setMinStock] = useState("50");

  function getBal(f: FabricItem) {
    const b = Array.isArray(f.fabric_balances) ? f.fabric_balances[0] : f.fabric_balances;
    return {
      available: Number(b?.available_qty ?? 0),
      reserved: Number(b?.reserved_qty ?? 0),
      inVendor: Number(b?.in_vendor_qty ?? 0),
      consumed: Number(b?.consumed_qty ?? 0),
      waste: Number(b?.waste_qty ?? 0),
    };
  }

  const totals = fabrics.reduce(
    (acc, f) => {
      const b = getBal(f);
      acc.available += b.available;
      acc.reserved += b.reserved;
      acc.inVendor += b.inVendor;
      acc.consumed += b.consumed;
      acc.waste += b.waste;
      return acc;
    },
    { available: 0, reserved: 0, inVendor: 0, consumed: 0, waste: 0 }
  );

  const filtered = fabrics.filter((f) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return `${f.fabric_code} ${f.name} ${f.fabric_type} ${f.color}`.toLowerCase().includes(q);
  });

  async function refresh() {
    const res = await fetch("/api/production/fabrics");
    if (res.ok) {
      const data = await res.json();
      setFabrics(data.fabrics ?? []);
      setMovements(data.movements ?? []);
    }
    router.refresh();
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await fetch("/api/production/fabrics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fabric_code: fabricCode || undefined,
        name,
        fabric_type: fabricType,
        color,
        unit,
        min_stock_threshold: Number(minStock) || 0,
      }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "Gagal menambah kain");
      return;
    }
    setShowForm(false);
    setName("");
    setFabricCode("");
    setColor("");
    await refresh();
  }

  async function handleAdjust(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustFabricId) return;
    setSaving(true);
    setError(null);
    const res = await fetch("/api/production/fabrics", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fabric_id: adjustFabricId,
        action: adjustAction,
        quantity: Number(adjustQty),
        notes: adjustNotes || undefined,
      }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "Gagal menyesuaikan stok kain");
      return;
    }
    setAdjustFabricId(null);
    setAdjustQty("");
    setAdjustNotes("");
    await refresh();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fabric Inventory (Bahan Baku)"
        description="Persediaan kain terpisah dari stok barang jadi Warehouse: Available, Reserved, In Vendor, Consumed, dan Waste."
        actions={
          canCreate && migrationReady ? (
            <Button size="sm" onClick={() => setShowForm((v) => !v)}>
              <Plus className="h-4 w-4" />
              Tambah Jenis Kain
            </Button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        <StatCard label="Available" value={totals.available.toLocaleString("id-ID")} />
        <StatCard label="Reserved" value={totals.reserved.toLocaleString("id-ID")} />
        <StatCard label="In Vendor" value={totals.inVendor.toLocaleString("id-ID")} />
        <StatCard label="Consumed" value={totals.consumed.toLocaleString("id-ID")} />
        <StatCard label="Waste / Sisa" value={totals.waste.toLocaleString("id-ID")} />
      </div>

      {showForm && (
        <Card className="p-5">
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Layers className="h-4 w-4 text-primary" />
                Master Jenis Kain Baru
              </h2>
              <button type="button" onClick={() => setShowForm(false)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
            {error && <div className="text-xs text-destructive bg-destructive/10 p-2 rounded">{error}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-medium text-muted-foreground">Nama Bahan *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Combed 24s Hitam"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Kode Bahan (opsional)</label>
                <input
                  value={fabricCode}
                  onChange={(e) => setFabricCode(e.target.value)}
                  placeholder="Otomatis jika kosong"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Jenis Kain *</label>
                <input
                  required
                  value={fabricType}
                  onChange={(e) => setFabricType(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Warna *</label>
                <input
                  required
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  placeholder="Hitam Jet"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Satuan *</label>
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="meter">Meter</option>
                  <option value="yard">Yard</option>
                  <option value="roll">Roll</option>
                  <option value="kg">Kg</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Min. Stok Alert</label>
                <input
                  type="number"
                  min={0}
                  value={minStock}
                  onChange={(e) => setMinStock(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setShowForm(false)}>
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Menyimpan..." : "Simpan Kain"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {adjustFabricId && (
        <Card className="p-5 border-primary/40">
          <form onSubmit={handleAdjust} className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-primary" />
                Penyesuaian / Alokasi / Waste Kain
              </h3>
              <button type="button" onClick={() => setAdjustFabricId(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            {error && <div className="text-xs text-destructive bg-destructive/10 p-2 rounded">{error}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-medium text-muted-foreground">Jenis Mutasi</label>
                <select
                  value={adjustAction}
                  onChange={(e) => setAdjustAction(e.target.value as typeof adjustAction)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="RESERVE">Alokasikan ke Produksi (Reserved)</option>
                  <option value="UNRESERVE">Kembalikan Alokasi ke Available</option>
                  <option value="WASTE">Catat Kain Rusak / Waste</option>
                  <option value="ADJUSTMENT">Tambah Stok Opname (+)</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Jumlah</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Catatan</label>
                <input
                  value={adjustNotes}
                  onChange={(e) => setAdjustNotes(e.target.value)}
                  placeholder="Alasan penyesuaian"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setAdjustFabricId(null)}>
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                Simpan Mutasi
              </Button>
            </div>
          </form>
        </Card>
      )}

      <div className="flex gap-2">
        <Button size="sm" variant={tab === "stock" ? "default" : "outline"} onClick={() => setTab("stock")}>
          Saldo Persediaan Kain
        </Button>
        <Button size="sm" variant={tab === "movements" ? "default" : "outline"} onClick={() => setTab("movements")}>
          Histori Pergerakan Kain ({movements.length})
        </Button>
      </div>

      {tab === "stock" ? (
        <Card className="p-4">
          <div className="relative max-w-sm mb-4">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode, nama, jenis, warna..."
              className="w-full rounded-lg border border-input bg-background pl-9 pr-3 py-1.5 text-sm"
            />
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Bahan & Kode</TableHead>
                <TableHead>Warna / Satuan</TableHead>
                <TableHead className="text-right">Available</TableHead>
                <TableHead className="text-right">Reserved</TableHead>
                <TableHead className="text-right">In Vendor</TableHead>
                <TableHead className="text-right">Consumed</TableHead>
                <TableHead className="text-right">Waste</TableHead>
                <TableHead className="text-right">Harga Beli Terakhir</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((f) => {
                const b = getBal(f);
                return (
                  <TableRow key={f.id}>
                    <TableCell>
                      <div className="font-semibold">{f.name}</div>
                      <div className="text-xs text-muted-foreground font-mono">
                        {f.fabric_code} • {f.fabric_type}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <Badge variant="outline">{f.color}</Badge>
                      <span className="ml-1.5 text-muted-foreground">{f.unit}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-semibold text-emerald-600">
                      {b.available.toLocaleString("id-ID")}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-amber-600">
                      {b.reserved.toLocaleString("id-ID")}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-blue-600 font-medium">
                      {b.inVendor.toLocaleString("id-ID")}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {b.consumed.toLocaleString("id-ID")}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-rose-600">
                      {b.waste.toLocaleString("id-ID")}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-xs">
                      {formatIDR(f.last_purchase_unit_cost)}
                    </TableCell>
                    <TableCell className="text-right">
                      {canCreate && (
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustFabricId(f.id);
                            setError(null);
                          }}
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          Mutasi
                        </button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
              {filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-8 text-xs text-muted-foreground">
                    Belum ada master kain.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      ) : (
        <Card className="p-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Waktu</TableHead>
                <TableHead>Kode Mutasi</TableHead>
                <TableHead>Kain</TableHead>
                <TableHead>Tipe</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead>Referensi</TableHead>
                <TableHead>Pelaksana</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {movements.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="text-xs">{formatDateTime(m.created_at)}</TableCell>
                  <TableCell className="font-mono text-xs">{m.movement_code}</TableCell>
                  <TableCell className="text-xs font-medium">
                    {m.fabrics?.name ?? "-"} ({m.fabrics?.color ?? ""})
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-[11px]">{m.movement_type}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-xs font-semibold">
                    {Number(m.quantity).toLocaleString("id-ID")} {m.fabrics?.unit ?? ""}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{m.reference_id}</TableCell>
                  <TableCell className="text-xs">{m.profiles?.full_name ?? "System"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
