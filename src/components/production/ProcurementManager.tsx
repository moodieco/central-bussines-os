"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PackagePlus, Plus, ShoppingCart, X } from "lucide-react";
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
import { formatDate, formatIDR } from "@/lib/core/format";

interface FabricOption {
  id: string;
  fabric_code: string;
  name: string;
  fabric_type: string;
  color: string;
  unit: string;
}

interface AccountOption {
  id: string;
  code: string;
  name: string;
  account_type: string;
}

interface PurchaseItem {
  id: string;
  fabric_id: string;
  unit: string;
  ordered_qty: number;
  received_qty: number;
  unit_price: number;
  line_total: number;
  fabrics?: { name: string; fabric_code: string; color: string } | null;
}

interface PurchaseRow {
  id: string;
  purchase_no: string;
  purchase_date: string;
  supplier_name: string;
  invoice_no: string | null;
  additional_cost: number;
  total_amount: number;
  status: string;
  payment_mode: string;
  payment_status: string;
  fabric_purchase_items: PurchaseItem[];
}

export function ProcurementManager({
  initialPurchases,
  fabrics,
  financeAccounts,
  canCreate,
  migrationReady,
}: {
  initialPurchases: PurchaseRow[];
  fabrics: FabricOption[];
  financeAccounts: AccountOption[];
  canCreate: boolean;
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [purchases, setPurchases] = useState<PurchaseRow[]>(initialPurchases);
  const [showForm, setShowForm] = useState(false);
  const [receivingPurchase, setReceivingPurchase] = useState<PurchaseRow | null>(null);
  const [receiveQtyMap, setReceiveQtyMap] = useState<Record<string, string>>({});
  const [receiveNotes, setReceiveNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [supplierName, setSupplierName] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [fabricId, setFabricId] = useState(fabrics[0]?.id ?? "");
  const [orderedQty, setOrderedQty] = useState("1000");
  const [unitPrice, setUnitPrice] = useState("35000");
  const [additionalCost, setAdditionalCost] = useState("0");
  const [paymentMode, setPaymentMode] = useState<"AP" | "DIRECT">("AP");
  const [paymentAccountId, setPaymentAccountId] = useState(financeAccounts[0]?.id ?? "");
  const [notes, setNotes] = useState("");

  async function refresh() {
    const res = await fetch("/api/production/procurement");
    if (res.ok) {
      const data = await res.json();
      setPurchases(data.purchases ?? []);
    }
    router.refresh();
  }

  async function handleCreatePurchase(e: React.FormEvent) {
    e.preventDefault();
    if (!fabricId) return;
    setSaving(true);
    setError(null);
    const selectedFabric = fabrics.find((f) => f.id === fabricId);
    const res = await fetch("/api/production/procurement", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        idempotency_key: `fabpo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        supplier_name: supplierName,
        invoice_no: invoiceNo || null,
        additional_cost: Number(additionalCost) || 0,
        status: "ORDERED",
        payment_mode: paymentMode,
        payment_account_id: paymentMode === "DIRECT" ? paymentAccountId : null,
        notes: notes || null,
        items: [
          {
            fabric_id: fabricId,
            unit: selectedFabric?.unit ?? "meter",
            ordered_qty: Number(orderedQty),
            unit_price: Number(unitPrice),
          },
        ],
      }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "Gagal membuat pembelian kain");
      return;
    }
    setShowForm(false);
    setSupplierName("");
    setInvoiceNo("");
    setNotes("");
    await refresh();
  }

  function openReceiveModal(p: PurchaseRow) {
    setReceivingPurchase(p);
    const init: Record<string, string> = {};
    for (const it of p.fabric_purchase_items ?? []) {
      const rem = Math.max(0, Number(it.ordered_qty) - Number(it.received_qty));
      init[it.id] = String(rem);
    }
    setReceiveQtyMap(init);
    setError(null);
  }

  async function handleReceive(e: React.FormEvent) {
    e.preventDefault();
    if (!receivingPurchase) return;
    const items = (receivingPurchase.fabric_purchase_items ?? [])
      .map((it) => ({
        purchase_item_id: it.id,
        received_qty: Number(receiveQtyMap[it.id] || 0),
        actual_unit_cost: Number(it.unit_price),
      }))
      .filter((x) => x.received_qty > 0);

    if (items.length === 0) {
      setError("Masukkan jumlah kain yang diterima (> 0)");
      return;
    }

    setSaving(true);
    setError(null);
    const res = await fetch("/api/production/procurement", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "receive",
        purchase_id: receivingPurchase.id,
        idempotency_key: `fabrec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        notes: receiveNotes || null,
        items,
      }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "Gagal mencatat penerimaan kain");
      return;
    }
    setReceivingPurchase(null);
    setReceiveNotes("");
    await refresh();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fabric Procurement (Pembelian Kain)"
        description="Catat pembelian kain, penerimaan sebagian atau penuh ke persediaan bahan baku, serta integrasi ke Finance (AP / Direct Payment)."
        actions={
          canCreate && migrationReady ? (
            <Button size="sm" onClick={() => setShowForm((v) => !v)} disabled={fabrics.length === 0}>
              <Plus className="h-4 w-4" />
              Buat Pembelian Kain
            </Button>
          ) : undefined
        }
      />

      {showForm && (
        <Card className="p-5">
          <form onSubmit={handleCreatePurchase} className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-primary" />
                Order Pembelian Kain Baru
              </h2>
              <button type="button" onClick={() => setShowForm(false)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
            {error && <div className="text-xs text-destructive bg-destructive/10 p-2 rounded">{error}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-medium text-muted-foreground">Supplier Kain *</label>
                <input
                  required
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="Toko Kain Nusantara"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">No. Invoice / Bukti</label>
                <input
                  value={invoiceNo}
                  onChange={(e) => setInvoiceNo(e.target.value)}
                  placeholder="INV-..."
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Pilih Kain *</label>
                <select
                  value={fabricId}
                  onChange={(e) => setFabricId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                >
                  {fabrics.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.fabric_code} — {f.name} ({f.color} / {f.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Jumlah Pembelian *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={orderedQty}
                  onChange={(e) => setOrderedQty(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Harga per Satuan (Rp) *</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Biaya Tambahan (Ongkir/dll)</label>
                <input
                  type="number"
                  min={0}
                  value={additionalCost}
                  onChange={(e) => setAdditionalCost(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Integrasi Pembayaran Finance</label>
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as "AP" | "DIRECT")}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="AP">Catat sebagai Hutang Usaha (Accounts Payable)</option>
                  <option value="DIRECT">Bayar Langsung via Akun Kas/Bank (Pending Finance)</option>
                </select>
              </div>
              {paymentMode === "DIRECT" && (
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Akun Kas / Bank</label>
                  <select
                    value={paymentAccountId}
                    onChange={(e) => setPaymentAccountId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                  >
                    {financeAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.code})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="text-xs font-medium text-muted-foreground">Catatan</label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setShowForm(false)}>
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Menyimpan..." : "Simpan Pembelian"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {receivingPurchase && (
        <Card className="p-5 border-primary/40">
          <form onSubmit={handleReceive} className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <PackagePlus className="h-4 w-4 text-primary" />
                Terima Kain — {receivingPurchase.purchase_no} ({receivingPurchase.supplier_name})
              </h3>
              <button type="button" onClick={() => setReceivingPurchase(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            {error && <div className="text-xs text-destructive bg-destructive/10 p-2 rounded">{error}</div>}
            <div className="space-y-2">
              {(receivingPurchase.fabric_purchase_items ?? []).map((it) => {
                const remaining = Math.max(0, Number(it.ordered_qty) - Number(it.received_qty));
                return (
                  <div key={it.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border p-3">
                    <div className="text-xs">
                      <div className="font-semibold">
                        {it.fabrics?.name ?? "Kain"} ({it.fabrics?.color})
                      </div>
                      <div className="text-muted-foreground">
                        Dipesan: {it.ordered_qty} {it.unit} • Sudah diterima: {it.received_qty} {it.unit} • Sisa: {remaining} {it.unit}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="text-xs text-muted-foreground">Terima sekarang:</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max={remaining}
                        value={receiveQtyMap[it.id] ?? "0"}
                        onChange={(e) => setReceiveQtyMap((prev) => ({ ...prev, [it.id]: e.target.value }))}
                        className="w-28 rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm text-right"
                      />
                      <span className="text-xs text-muted-foreground">{it.unit}</span>
                    </div>
                  </div>
                );
              })}
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Catatan Penerimaan</label>
              <input
                value={receiveNotes}
                onChange={(e) => setReceiveNotes(e.target.value)}
                placeholder="Kondisi roll/meter aktual..."
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setReceivingPurchase(null)}>
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Memproses..." : "Posting Penerimaan Kain"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="p-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>No. Pembelian</TableHead>
              <TableHead>Tanggal</TableHead>
              <TableHead>Supplier & Invoice</TableHead>
              <TableHead>Item Kain</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Finance</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {purchases.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="font-mono text-xs font-semibold">{p.purchase_no}</TableCell>
                <TableCell className="text-xs">{formatDate(p.purchase_date)}</TableCell>
                <TableCell className="text-xs">
                  <div className="font-medium">{p.supplier_name}</div>
                  {p.invoice_no && <div className="text-muted-foreground">{p.invoice_no}</div>}
                </TableCell>
                <TableCell className="text-xs">
                  {(p.fabric_purchase_items ?? []).map((it) => (
                    <div key={it.id}>
                      {it.fabrics?.name}: {it.received_qty}/{it.ordered_qty} {it.unit}
                    </div>
                  ))}
                </TableCell>
                <TableCell className="text-right tabular-nums text-xs font-semibold">
                  {formatIDR(p.total_amount)}
                </TableCell>
                <TableCell>
                  <Badge variant="outline" className="text-[11px]">
                    {p.payment_mode} • {p.payment_status}
                  </Badge>
                </TableCell>
                <TableCell>
                  <Badge variant={p.status === "RECEIVED" ? "default" : "secondary"}>{p.status}</Badge>
                </TableCell>
                <TableCell className="text-right">
                  {canCreate && p.status !== "RECEIVED" && p.status !== "CANCELLED" && (
                    <Button size="sm" variant="outline" onClick={() => openReceiveModal(p)}>
                      Terima Kain
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {purchases.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="text-center py-8 text-xs text-muted-foreground">
                  Belum ada transaksi pembelian kain.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
