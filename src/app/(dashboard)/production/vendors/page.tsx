"use client";

import { useEffect, useState } from "react";
import { ExternalLink, MapPin, Plus, X } from "lucide-react";
import { PageHeader } from "@/components/kit/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { QRCodeImage } from "@/components/qr/QRCodeImage";
import { formatDate, formatIDR } from "@/lib/core/format";

interface VendorItem {
  id: string;
  vendor_code: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  address: string | null;
  maps_url?: string | null;
  pic_name: string | null;
  work_type: string;
  vendor_category?: "production" | "cutter" | "fabric";
  sewing_rate: number;
  notes: string | null;
  is_active: boolean;
  metrics: {
    totalJobs: number;
    inProgressUnits: number;
    completedUnits: number;
    unreturnedUnits: number;
    dispatchCount: number;
    receivingCount: number;
  };
  recentDispatches: Array<{ id: string; dispatch_no: string; dispatch_date: string; qty_sent: number }>;
  recentReceivings: Array<{ id: string; receiving_no: string; receiving_date: string }>;
}

const EMPTY_FORM = {
  name: "",
  contact_name: "",
  phone: "",
  address: "",
  maps_url: "",
  pic_name: "",
  vendor_category: "production" as "production" | "cutter" | "fabric",
  work_type: "Jahit CMT",
  sewing_rate: "",
  notes: "",
};

export default function ProductionVendorsPage() {
  const [vendors, setVendors] = useState<VendorItem[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<"production" | "cutter" | "fabric">("production");
  const [selected, setSelected] = useState<VendorItem | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  async function load() {
    setLoading(true);
    const res = await fetch("/api/production/vendors");
    const json = await res.json();
    if (!res.ok) setError(json.error ?? "Gagal memuat vendor");
    else setVendors(json.vendors ?? []);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMsg(null);
    const res = await fetch("/api/production/vendors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        maps_url: form.maps_url.trim() || null,
        sewing_rate: Number(form.sewing_rate || 0),
      }),
    });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(json.error ?? "Gagal menambah vendor");
      return;
    }
    setMsg(`Vendor ${json.vendor?.vendor_code} (${json.vendor?.name}) berhasil ditambahkan.`);
    setForm(EMPTY_FORM);
    setShowAddModal(false);
    await load();
  }

  const filteredVendors = vendors.filter((v) => {
    return (v.vendor_category ?? "production") === categoryFilter;
  });

  async function toggleActive(v: VendorItem) {
    await fetch("/api/production/vendors", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: v.id, is_active: !v.is_active }),
    });
    await load();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Direktori Vendor Produksi"
        description="Kelola vendor Production (CMT), Pemotong, dan Fabric lengkap dengan tautan Maps lokasi untuk QR Surat Jalan."
        actions={
          <Button
            size="sm"
            onClick={() => {
              setForm({
                ...EMPTY_FORM,
                vendor_category: categoryFilter,
                work_type:
                  categoryFilter === "cutter"
                    ? "Pemotong Kain"
                    : categoryFilter === "fabric"
                    ? "Supplier Kain"
                    : "Jahit CMT",
              });
              setShowAddModal(true);
            }}
          >
            <Plus className="h-4 w-4 mr-1.5" /> Tambah Vendor
          </Button>
        }
      />

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-600">{error}</div>
      )}
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-700">{msg}</div>
      )}

      {/* 3 Category Buttons on Top: Production (default), Pemotong, Fabric */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "production", label: "Production (CMT)" },
            { id: "cutter", label: "Pemotong" },
            { id: "fabric", label: "Fabric" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setCategoryFilter(tab.id)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
              categoryFilter === tab.id
                ? "bg-primary text-primary-foreground shadow-sm"
                : "bg-card border border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Vendor List */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Daftar Vendor{" "}
            {categoryFilter === "production" ? "Production" : categoryFilter === "cutter" ? "Pemotong" : "Fabric"} (
            {filteredVendors.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Memuat vendor...</p>
          ) : filteredVendors.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              Belum ada vendor di kategori ini. Klik &ldquo;Tambah Vendor&rdquo; di pojok kanan atas.
            </p>
          ) : (
            <div className="space-y-3">
              {filteredVendors.map((v) => (
                <div
                  key={v.id}
                  className="p-4 rounded-xl border border-border/80 bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{v.name}</span>
                      <Badge variant="outline">{v.vendor_code}</Badge>
                      <Badge variant={v.is_active ? "default" : "secondary"}>
                        {v.is_active ? "Aktif" : "Nonaktif"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {v.work_type} · Tarif: {formatIDR(v.sewing_rate)}/pcs · PIC: {v.pic_name || "-"} ({v.phone || "-"})
                    </p>
                    {v.maps_url && (
                      <a
                        href={v.maps_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline"
                      >
                        <MapPin className="h-3 w-3" /> Link Google Maps <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <div className="flex flex-wrap gap-3 text-xs pt-1 tabular-nums">
                      <span>PO: <strong>{v.metrics.totalJobs}</strong></span>
                      <span>Dijahit: <strong>{v.metrics.inProgressUnits}</strong> pcs</span>
                      <span>Selesai: <strong className="text-emerald-600">{v.metrics.completedUnits}</strong> pcs</span>
                      <span>Blm Kembali: <strong className="text-amber-600">{v.metrics.unreturnedUnits}</strong> pcs</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button variant="outline" size="sm" onClick={() => setSelected(v)}>
                      Detail
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => toggleActive(v)}>
                      {v.is_active ? "Nonaktifkan" : "Aktifkan"}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Closed by default Add Vendor Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-card rounded-2xl border border-border shadow-xl w-full max-w-lg p-5 space-y-3 text-sm">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="font-semibold">Tambah Vendor Baru</h3>
              <button type="button" onClick={() => setShowAddModal(false)}><X className="h-4 w-4" /></button>
            </div>
            <input
              required
              placeholder="Nama Vendor *"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full h-9 rounded-lg border border-border bg-background px-3"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                placeholder="PIC Vendor"
                value={form.pic_name}
                onChange={(e) => setForm({ ...form, pic_name: e.target.value })}
                className="h-9 rounded-lg border border-border bg-background px-3"
              />
              <input
                placeholder="No. Telepon"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="h-9 rounded-lg border border-border bg-background px-3"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={form.vendor_category}
                onChange={(e) => {
                  const cat = e.target.value as "production" | "cutter" | "fabric";
                  setForm({
                    ...form,
                    vendor_category: cat,
                    work_type: cat === "cutter" ? "Pemotong Kain" : cat === "fabric" ? "Supplier Kain" : "Jahit CMT",
                  });
                }}
                className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
              >
                <option value="production">Production (CMT)</option>
                <option value="cutter">Pemotong</option>
                <option value="fabric">Fabric</option>
              </select>
              <input
                placeholder="Jenis Pekerjaan"
                value={form.work_type}
                onChange={(e) => setForm({ ...form, work_type: e.target.value })}
                className="h-9 rounded-lg border border-border bg-background px-3"
              />
            </div>
            <input
              placeholder="Alamat Lengkap Vendor"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full h-9 rounded-lg border border-border bg-background px-3"
            />
            <input
              type="url"
              placeholder="Link Google Maps Lokasi (untuk QR Surat Jalan)"
              value={form.maps_url}
              onChange={(e) => setForm({ ...form, maps_url: e.target.value })}
              className="w-full h-9 rounded-lg border border-border bg-background px-3"
            />
            <textarea
              placeholder="Catatan"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full rounded-lg border border-border bg-background p-2.5 min-h-[60px]"
            />
            <p className="text-[11px] text-muted-foreground">Kode Vendor (`VND-...`) dibuat otomatis oleh sistem.</p>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowAddModal(false)}>Batal</Button>
              <Button type="submit" disabled={saving}>{saving ? "Menyimpan..." : "Simpan Vendor"}</Button>
            </div>
          </form>
        </div>
      )}

      {/* Vendor Detail Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <Card className="w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-3">
              <div>
                <CardTitle className="text-base">{selected.name}</CardTitle>
                <p className="text-xs text-muted-foreground font-mono">
                  {selected.vendor_code} · {selected.work_type}
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>Tutup</Button>
            </CardHeader>
            <CardContent className="space-y-4 pt-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <p><strong>PIC:</strong> {selected.pic_name || "-"}</p>
                  <p><strong>Telepon:</strong> {selected.phone || "-"}</p>
                  <p><strong>Alamat:</strong> {selected.address || "-"}</p>
                  <p><strong>Tarif:</strong> {formatIDR(selected.sewing_rate)} / pcs</p>
                  {selected.maps_url && (
                    <a
                      href={selected.maps_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-indigo-600 hover:underline pt-1"
                    >
                      <MapPin className="h-3.5 w-3.5" /> Buka Lokasi di Google Maps
                    </a>
                  )}
                </div>
                {selected.maps_url && (
                  <div className="flex flex-col items-center justify-center p-3 rounded-xl border border-border bg-muted/20">
                    <QRCodeImage value={selected.maps_url} size={110} />
                    <span className="text-[10px] text-muted-foreground mt-1.5">QR Lokasi Surat Jalan</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-border">
                <div>
                  <p className="font-semibold mb-2">Pengiriman Kain/Potong ({selected.recentDispatches.length})</p>
                  <div className="space-y-1.5">
                    {selected.recentDispatches.length === 0 ? (
                      <p className="text-muted-foreground">Belum ada pengiriman.</p>
                    ) : (
                      selected.recentDispatches.map((d) => (
                        <div key={d.id} className="flex justify-between p-2 rounded-lg bg-muted/40">
                          <span>{d.dispatch_no} ({formatDate(d.dispatch_date)})</span>
                          <span className="font-semibold tabular-nums">{d.qty_sent}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                <div>
                  <p className="font-semibold mb-2">Penerimaan Barang Jadi ({selected.recentReceivings.length})</p>
                  <div className="space-y-1.5">
                    {selected.recentReceivings.length === 0 ? (
                      <p className="text-muted-foreground">Belum ada penerimaan.</p>
                    ) : (
                      selected.recentReceivings.map((r) => (
                        <div key={r.id} className="flex justify-between p-2 rounded-lg bg-muted/40">
                          <span>{r.receiving_no}</span>
                          <span>{formatDate(r.receiving_date)}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
