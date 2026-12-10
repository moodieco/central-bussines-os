"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, Eye, Phone, Plus, Search, X } from "lucide-react";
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
import { formatIDR } from "@/lib/core/format";

export interface VendorRow {
  id: string;
  vendor_code: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  address: string | null;
  pic_name: string | null;
  work_type: string;
  default_rate_per_pcs: number;
  notes: string | null;
  is_active: boolean;
  stats: {
    total_orders: number;
    total_target_qty: number;
    in_progress_qty: number;
    completed_qty: number;
    received_qty: number;
    pending_return_qty: number;
  };
}

export function VendorsManager({
  initialVendors,
  canManage,
  migrationReady,
}: {
  initialVendors: VendorRow[];
  canManage: boolean;
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [vendors, setVendors] = useState<VendorRow[]>(initialVendors);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [picName, setPicName] = useState("");
  const [workType, setWorkType] = useState("Jahit");
  const [rate, setRate] = useState("0");
  const [notes, setNotes] = useState("");

  const filtered = vendors.filter((v) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return `${v.name} ${v.vendor_code} ${v.work_type} ${v.pic_name ?? ""} ${v.phone ?? ""}`
      .toLowerCase()
      .includes(q);
  });

  async function refresh() {
    const res = await fetch("/api/production/vendors");
    if (res.ok) {
      const data = await res.json();
      setVendors(data.vendors ?? []);
    }
    router.refresh();
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await fetch("/api/production/vendors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        contact_person: contactPerson || null,
        phone: phone || null,
        address: address || null,
        pic_name: picName || null,
        work_type: workType,
        default_rate_per_pcs: Number(rate) || 0,
        notes: notes || null,
      }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "Gagal menambah vendor");
      return;
    }
    setShowForm(false);
    setName("");
    setContactPerson("");
    setPhone("");
    setAddress("");
    setPicName("");
    setRate("0");
    setNotes("");
    await refresh();
  }

  async function toggleStatus(v: VendorRow) {
    await fetch("/api/production/vendors", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: v.id, is_active: !v.is_active }),
    });
    await refresh();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Vendor Penjahit & Mitra Produksi"
        description="Direktori vendor eksternal, tarif jahit, kapasitas pengerjaan, dan riwayat transaksi."
        actions={
          canManage && migrationReady ? (
            <Button size="sm" onClick={() => setShowForm((v) => !v)}>
              <Plus className="h-4 w-4" />
              Tambah Vendor
            </Button>
          ) : undefined
        }
      />

      {!migrationReady && (
        <div className="rounded-xl border border-amber-300/60 bg-amber-50/70 dark:bg-amber-950/20 p-4 text-xs text-amber-800 dark:text-amber-300">
          Jalankan migrasi <code className="font-mono font-semibold">supabase/migrations/0006_production_core.sql</code> dan <code className="font-mono font-semibold">0007_production_orders_and_delivery.sql</code> di Supabase SQL Editor.
        </div>
      )}

      {showForm && (
        <Card className="p-5">
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Building2 className="h-4 w-4 text-primary" />
                Daftarkan Vendor Baru
              </h2>
              <button type="button" onClick={() => setShowForm(false)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
            {error && (
              <div className="rounded-lg bg-destructive/10 border border-destructive/20 px-3 py-2 text-xs text-destructive">
                {error}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-medium text-muted-foreground">Nama Vendor *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Konveksi Maju Jaya"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Jenis Pekerjaan</label>
                <select
                  value={workType}
                  onChange={(e) => setWorkType(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="Jahit">Jahit</option>
                  <option value="Potong & Jahit">Potong & Jahit</option>
                  <option value="Sablon / Bordir">Sablon / Bordir</option>
                  <option value="Finishing">Finishing</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Tarif Jahit Default / pcs (Rp)</label>
                <input
                  type="number"
                  min={0}
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">PIC</label>
                <input
                  value={picName}
                  onChange={(e) => setPicName(e.target.value)}
                  placeholder="Nama PIC"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Kontak</label>
                <input
                  value={contactPerson}
                  onChange={(e) => setContactPerson(e.target.value)}
                  placeholder="Kontak person"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Nomor Telepon</label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0812..."
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-muted-foreground">Alamat</label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Alamat workshop vendor"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Catatan</label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Catatan tambahan"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setShowForm(false)}>
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Menyimpan..." : "Simpan Vendor"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="relative flex-1 max-w-sm">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, kode, jenis pekerjaan, PIC..."
              className="w-full rounded-lg border border-input bg-background pl-9 pr-3 py-1.5 text-sm"
            />
          </div>
          <span className="text-xs text-muted-foreground">{filtered.length} vendor</span>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Vendor</TableHead>
              <TableHead>Jenis & Tarif</TableHead>
              <TableHead>Kontak & PIC</TableHead>
              <TableHead className="text-right">Order</TableHead>
              <TableHead className="text-right">Sedang Dijahit</TableHead>
              <TableHead className="text-right">Belum Kembali</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((v) => (
              <TableRow key={v.id}>
                <TableCell>
                  <div className="font-semibold text-foreground">{v.name}</div>
                  <div className="text-xs text-muted-foreground font-mono">{v.vendor_code}</div>
                </TableCell>
                <TableCell>
                  <Badge variant="outline" className="text-[11px]">{v.work_type}</Badge>
                  <div className="text-xs text-muted-foreground mt-1">
                    {formatIDR(v.default_rate_per_pcs)} / pcs
                  </div>
                </TableCell>
                <TableCell>
                  <div className="text-xs font-medium">{v.pic_name || v.contact_person || "-"}</div>
                  {v.phone && (
                    <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                      <Phone className="h-3 w-3" /> {v.phone}
                    </div>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums font-medium">{v.stats.total_orders}</TableCell>
                <TableCell className="text-right tabular-nums">{v.stats.in_progress_qty.toLocaleString("id-ID")} pcs</TableCell>
                <TableCell className="text-right tabular-nums text-amber-600 dark:text-amber-400 font-medium">
                  {v.stats.pending_return_qty.toLocaleString("id-ID")} pcs
                </TableCell>
                <TableCell>
                  <Badge variant={v.is_active ? "default" : "secondary"}>
                    {v.is_active ? "Aktif" : "Nonaktif"}
                  </Badge>
                </TableCell>
                <TableCell className="text-right space-x-2">
                  <Link
                    href={`/production/vendors/${v.id}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <Eye className="h-3.5 w-3.5" /> Detail
                  </Link>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => toggleStatus(v)}
                      className="text-xs text-muted-foreground hover:text-foreground underline ml-2"
                    >
                      {v.is_active ? "Nonaktifkan" : "Aktifkan"}
                    </button>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="text-center py-8 text-xs text-muted-foreground">
                  Belum ada data vendor penjahit.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
