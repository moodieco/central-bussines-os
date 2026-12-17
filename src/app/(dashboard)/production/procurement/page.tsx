"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/kit/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionDialog, DateInputDDMMYY } from "@/components/kit/confirm-dialog";
import { formatDate } from "@/lib/core/format";

interface FabricOption {
  id: string;
  fabric_code: string;
  name: string;
  fabric_type?: string;
  color: string;
  unit: string;
}

interface VendorOption {
  id: string;
  name: string;
  phone?: string | null;
  vendor_category?: "production" | "cutter" | "fabric";
}

interface ProcurementRow {
  id: string;
  procurement_no: string;
  purchase_date: string;
  supplier_name: string;
  invoice_no: string | null;
  status: string;
  fabric_procurement_items: Array<{
    id: string;
    fabric_id: string;
    fabric_name: string;
    color: string;
    unit: string;
    ordered_qty: number;
    received_qty: number;
  }>;
}

interface PurchaseItemRow {
  fabric_key: string;
  fabric_id: string;
  ordered_qty: string;
  unit: "yard" | "meter" | "cm";
}

export default function FabricProcurementPage() {
  const [fabrics, setFabrics] = useState<FabricOption[]>([]);
  const [fabricVendors, setFabricVendors] = useState<VendorOption[]>([]);
  const [procurements, setProcurements] = useState<ProcurementRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [receiveDraft, setReceiveDraft] = useState<{
    procId: string;
    itemId: string;
    label: string;
    remaining: number;
    unit: string;
    qty: string;
  } | null>(null);
  const [confirmReceiveOpen, setConfirmReceiveOpen] = useState(false);

  const [form, setForm] = useState({
    purchase_date: new Date().toISOString().slice(0, 10),
    supplier_name: "",
    supplier_contact: "",
    invoice_no: "",
    direct_receive: false,
    notes: "",
  });

  const [rows, setRows] = useState<PurchaseItemRow[]>([
    { fabric_key: "", fabric_id: "", ordered_qty: "", unit: "yard" },
  ]);

  async function load() {
    const [fRes, pRes, vRes] = await Promise.all([
      fetch("/api/production/fabrics"),
      fetch("/api/production/procurement"),
      fetch("/api/production/vendors"),
    ]);
    const [fJson, pJson, vJson] = await Promise.all([fRes.json(), pRes.json(), vRes.json()]);
    setFabrics(fJson.fabrics ?? []);
    setProcurements(pJson.procurements ?? []);
    const allVendors: VendorOption[] = vJson.vendors ?? [];
    setFabricVendors(allVendors.filter((v) => v.vendor_category === "fabric"));
  }

  useEffect(() => {
    load();
  }, []);

  const fabricTypeGroups = useMemo(() => {
    const seen = new Map<string, string>();
    for (const f of fabrics) {
      if (!seen.has(f.name)) {
        seen.set(f.name, f.fabric_type ? `${f.name} (${f.fabric_type})` : f.name);
      }
    }
    return Array.from(seen.entries());
  }, [fabrics]);

  function requestCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    if (!form.supplier_name) {
      setError("Pilih supplier kain dari daftar Vendor Kain terlebih dahulu.");
      return;
    }
    const validRows = rows.filter((r) => r.fabric_id && Number(r.ordered_qty) > 0);
    if (validRows.length === 0) {
      setError("Pilih jenis & warna kain serta isi QTY (> 0).");
      return;
    }
    setConfirmCreateOpen(true);
  }

  async function executeCreate() {
    const validRows = rows.filter((r) => r.fabric_id && Number(r.ordered_qty) > 0);
    setConfirmCreateOpen(false);
    setSaving(true);
    const res = await fetch("/api/production/procurement", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        idempotency_key: `proc-${Date.now()}`,
        purchase_date: form.purchase_date,
        supplier_name: form.supplier_name,
        supplier_contact: form.supplier_contact || null,
        invoice_no: form.invoice_no || null,
        additional_cost: 0,
        payment_status: "UNPAID",
        direct_receive: form.direct_receive,
        notes: form.notes || null,
        items: validRows.map((r) => ({
          fabric_id: r.fabric_id,
          ordered_qty: Number(r.ordered_qty),
          unit_price: 0,
          unit: r.unit,
        })),
      }),
    });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) setError(json.error ?? "Gagal membuat pembelian kain");
    else {
      setMsg(
        `Pembelian ${json.procurement?.procurement_no} (${validRows.length} item kain) berhasil dicatat${
          form.direct_receive ? " & langsung masuk stok." : " & menunggu penerimaan."
        }`
      );
      setForm({
        purchase_date: new Date().toISOString().slice(0, 10),
        supplier_name: "",
        supplier_contact: "",
        invoice_no: "",
        direct_receive: false,
        notes: "",
      });
      setRows([{ fabric_key: "", fabric_id: "", ordered_qty: "", unit: "yard" }]);
      await load();
    }
  }

  async function executeReceive() {
    if (!receiveDraft) return;
    const qty = Number(receiveDraft.qty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError("Jumlah penerimaan kain harus > 0.");
      setConfirmReceiveOpen(false);
      return;
    }

    setConfirmReceiveOpen(false);
    setSaving(true);
    setError(null);
    const res = await fetch("/api/production/procurement", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "receive",
        idempotency_key: `fr-${receiveDraft.itemId}-${Date.now()}`,
        procurement_id: receiveDraft.procId,
        procurement_item_id: receiveDraft.itemId,
        received_qty: qty,
      }),
    });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) setError(json.error ?? "Gagal menerima kain");
    else {
      setMsg(`Penerimaan ${json.receipt_no} masuk ke stok bahan baku.`);
      setReceiveDraft(null);
      await load();
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fabric Procurement"
        description="Pembelian kain dari Vendor Kain terdaftar (Jenis Kain, Warna, QTY). Harga aktual & status pembayaran dikelola di Finance > Biaya Produksi."
      />

      {error && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-600">{error}</div>}
      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-700">{msg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="text-base">Catat Pembelian Kain</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={requestCreate} className="space-y-3 text-xs">
              <DateInputDDMMYY
                required
                value={form.purchase_date}
                onChange={(v) => setForm({ ...form, purchase_date: v })}
                className="w-full"
              />
              <select
                required
                value={form.supplier_name}
                onChange={(e) => {
                  const name = e.target.value;
                  const match = fabricVendors.find((v) => v.name === name);
                  setForm({
                    ...form,
                    supplier_name: name,
                    supplier_contact: match?.phone ?? "",
                  });
                }}
                className="w-full h-9 rounded-lg border border-border bg-background px-3 text-sm"
              >
                <option value="">
                  {fabricVendors.length === 0
                    ? "Belum ada Vendor Kain (tambah di menu Vendors) *"
                    : "Pilih Supplier Kain (Vendor Fabric) *"}
                </option>
                {fabricVendors.map((v) => (
                  <option key={v.id} value={v.name}>
                    {v.name}
                  </option>
                ))}
              </select>
              <input
                placeholder="No. Invoice / Bukti (opsional)"
                value={form.invoice_no}
                onChange={(e) => setForm({ ...form, invoice_no: e.target.value })}
                className="w-full h-9 rounded-lg border border-border bg-background px-3 text-sm"
              />

              {/* Multi-fabric lines with separate Jenis Kain + Warna columns */}
              <div className="space-y-2 border border-border rounded-xl p-2.5 bg-muted/20">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Item Kain Dibeli ({rows.length})</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const last = rows[rows.length - 1];
                      setRows((prev) => [
                        ...prev,
                        {
                          fabric_key: last?.fabric_key ?? "",
                          fabric_id: "",
                          ordered_qty: "",
                          unit: "yard",
                        },
                      ]);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" /> Tambah
                  </Button>
                </div>

                {rows.map((row, idx) => {
                  const colorOptions = fabrics.filter((f) => f.name === row.fabric_key);
                  return (
                    <div key={idx} className="space-y-1.5 p-2 rounded-lg border border-border/60 bg-background">
                      <div className="grid grid-cols-12 gap-1.5 items-center">
                        <select
                          required
                          value={row.fabric_key}
                          onChange={(e) => {
                            const fk = e.target.value;
                            setRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, fabric_key: fk, fabric_id: "" } : r
                              )
                            );
                          }}
                          className="col-span-6 h-8 rounded-lg border border-border bg-background px-2"
                        >
                          <option value="">Pilih Jenis Kain *</option>
                          {fabricTypeGroups.map(([name, label]) => (
                            <option key={name} value={name}>{label}</option>
                          ))}
                        </select>

                        <select
                          required
                          value={row.fabric_id}
                          onChange={(e) => {
                            const fid = e.target.value;
                            const chosen = fabrics.find((f) => f.id === fid);
                            setRows((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? {
                                      ...r,
                                      fabric_id: fid,
                                      unit: (chosen?.unit as "yard" | "meter" | "cm") ?? r.unit,
                                    }
                                  : r
                              )
                            );
                          }}
                          className={rows.length > 1 ? "col-span-5 h-8 rounded-lg border border-border bg-background px-2" : "col-span-6 h-8 rounded-lg border border-border bg-background px-2"}
                        >
                          <option value="">Pilih Warna *</option>
                          {colorOptions.map((f) => (
                            <option key={f.id} value={f.id}>{f.color}</option>
                          ))}
                        </select>

                        {rows.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                            className="col-span-1 text-rose-500 p-1 flex justify-center"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-12 gap-1.5">
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          placeholder="QTY"
                          value={row.ordered_qty}
                          onChange={(e) => {
                            const v = e.target.value;
                            setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ordered_qty: v } : r)));
                          }}
                          className="col-span-7 h-8 rounded-lg border border-border bg-background px-2"
                        />
                        <select
                          value={row.unit}
                          onChange={(e) => {
                            const v = e.target.value as "yard" | "meter" | "cm";
                            setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, unit: v } : r)));
                          }}
                          className="col-span-5 h-8 rounded-lg border border-border bg-background px-2"
                        >
                          <option value="yard">yard</option>
                          <option value="meter">meter</option>
                          <option value="cm">cm</option>
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Direct Receive vs Gradual Receive */}
              <div className="p-2.5 rounded-lg border border-border bg-muted/20 space-y-1.5">
                <span className="font-semibold block">Penerimaan Barang</span>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    checked={!form.direct_receive}
                    onChange={() => setForm({ ...form, direct_receive: false })}
                  />
                  <span>Tidak Langsung Diterima (Default · Terima bertahap)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    checked={form.direct_receive}
                    onChange={() => setForm({ ...form, direct_receive: true })}
                  />
                  <span>Langsung Diterima (Otomatis tambah stok kain)</span>
                </label>
              </div>

              <Button type="submit" className="w-full" disabled={saving}>
                {saving ? "Menyimpan..." : "Simpan Pembelian"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Daftar Pembelian Kain ({procurements.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {procurements.map((p) => (
              <div key={p.id} className="p-4 rounded-xl border border-border/80 bg-muted/20 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{p.procurement_no}</span>
                    <Badge variant="outline">{p.status}</Badge>
                  </div>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">{formatDate(p.purchase_date)}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Supplier: {p.supplier_name} · Tgl: {formatDate(p.purchase_date)} · Invoice: {p.invoice_no || "-"}
                </p>
                <div className="space-y-1.5 pt-1">
                  {p.fabric_procurement_items?.map((it) => {
                    const rem = Number(it.ordered_qty) - Number(it.received_qty);
                    return (
                      <div key={it.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-background border border-border/60">
                        <div>
                          <span className="font-medium">{it.fabric_name} ({it.color})</span>
                          <span className="text-muted-foreground ml-2 tabular-nums whitespace-nowrap">
                            Diterima: {it.received_qty} / {it.ordered_qty} {it.unit}
                          </span>
                        </div>
                        {rem > 0 && p.status !== "CANCELLED" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setReceiveDraft({
                                procId: p.id,
                                itemId: it.id,
                                label: `${it.fabric_name} (${it.color})`,
                                remaining: rem,
                                unit: it.unit,
                                qty: String(rem),
                              })
                            }
                          >
                            Terima Kain
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {receiveDraft && (
        <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl max-w-md w-full p-5 shadow-xl space-y-4">
            <div>
              <h3 className="text-sm font-semibold">Terima Kain ke Gudang Bahan Baku</h3>
              <p className="text-xs text-muted-foreground mt-1">
                {receiveDraft.label} · Sisa belum diterima: {receiveDraft.remaining} {receiveDraft.unit}
              </p>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Jumlah Diterima ({receiveDraft.unit})</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max={receiveDraft.remaining}
                value={receiveDraft.qty}
                onChange={(e) => setReceiveDraft({ ...receiveDraft, qty: e.target.value })}
                className="w-full h-9 rounded-lg border border-border bg-background px-3 text-sm tabular-nums"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setReceiveDraft(null)}>
                Batal
              </Button>
              <Button type="button" size="sm" onClick={() => setConfirmReceiveOpen(true)}>
                Lanjut Konfirmasi
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmActionDialog
        open={confirmCreateOpen}
        onCancel={() => setConfirmCreateOpen(false)}
        onConfirm={executeCreate}
        loading={saving}
        title="Simpan Pembelian Kain?"
        description={`Catat pembelian kain dari ${form.supplier_name || "supplier"} (${rows.filter((r) => r.fabric_id && Number(r.ordered_qty) > 0).length} item${form.direct_receive ? ", langsung masuk stok kain" : ""})?`}
        confirmLabel="Ya, Simpan"
      />

      <ConfirmActionDialog
        open={confirmReceiveOpen}
        onCancel={() => setConfirmReceiveOpen(false)}
        onConfirm={executeReceive}
        loading={saving}
        title="Konfirmasi Penerimaan Kain?"
        description={`Terima ${receiveDraft?.qty ?? 0} ${receiveDraft?.unit ?? ""} untuk ${receiveDraft?.label ?? ""} ke stok kain?`}
        confirmLabel="Ya, Terima Kain"
      />
    </div>
  );
}
