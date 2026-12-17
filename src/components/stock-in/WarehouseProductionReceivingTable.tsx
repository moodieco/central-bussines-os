"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, PackageCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/kit/confirm-dialog";

export interface WarehousePoRow {
  id: string;
  po_number: string;
  order_date: string;
  status: string;
  target_qty: number;
  good_received_qty: number;
  defect_qty: number;
  shortage_qty: number;
  vendor_name: string;
  items: Array<{
    id: string;
    sku: string;
    product_name: string;
    color: string;
    size: string;
    target_qty: number;
    cmt_dispatched_qty: number;
    good_received_qty: number;
    defect_qty: number;
    shortage_qty: number;
  }>;
}

export function WarehouseProductionReceivingTable({
  orders,
}: {
  orders: WarehousePoRow[];
}) {
  const router = useRouter();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [inputs, setInputs] = useState<
    Record<string, Record<string, { sent: string; received: string; good: string; defect: string; shortage: string }>>
  >({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [confirmPo, setConfirmPo] = useState<WarehousePoRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  function toggleExpand(po: WarehousePoRow) {
    if (expandedId === po.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(po.id);
    if (!inputs[po.id]) {
      const poInputs: Record<string, { sent: string; received: string; good: string; defect: string; shortage: string }> = {};
      for (const it of po.items) {
        const rem = Math.max(0, it.target_qty - it.good_received_qty - it.defect_qty - it.shortage_qty);
        poInputs[it.id] = {
          sent: "",
          received: "",
          good: "",
          defect: "",
          shortage: "",
        };
      }
      setInputs((prev) => ({ ...prev, [po.id]: poInputs }));
    }
  }

  function requestConfirmReceiving(po: WarehousePoRow) {
    setError(null);
    setSuccessMsg(null);
    const poIn = inputs[po.id] ?? {};
    const items = po.items
      .map((it) => {
        const row = poIn[it.id] ?? { sent: "0", received: "0", good: "0", defect: "0", shortage: "0" };
        return {
          good_qty: Number(row.good || 0),
          defect_qty: Number(row.defect || 0),
          shortage_qty: Number(row.shortage || 0),
        };
      })
      .filter((x) => x.good_qty + x.defect_qty + x.shortage_qty > 0);

    if (items.length === 0) {
      setError("Minimal 1 SKU harus memiliki kuantitas penerimaan > 0.");
      return;
    }
    setConfirmPo(po);
  }

  async function executeConfirmReceiving() {
    if (!confirmPo) return;
    const po = confirmPo;
    setConfirmPo(null);
    setSubmitting(po.id);
    setError(null);
    setSuccessMsg(null);
    const poIn = inputs[po.id] ?? {};
    const items = po.items
      .map((it) => {
        const row = poIn[it.id] ?? { sent: "0", received: "0", good: "0", defect: "0", shortage: "0" };
        return {
          production_order_item_id: it.id,
          sent_by_vendor_qty: Number(row.sent || 0),
          received_qty: Number(row.received || 0),
          good_qty: Number(row.good || 0),
          defect_qty: Number(row.defect || 0),
          shortage_qty: Number(row.shortage || 0),
          unit_cost_applied: 0,
        };
      })
      .filter((x) => x.good_qty + x.defect_qty + x.shortage_qty > 0);

    if (items.length === 0) {
      setSubmitting(null);
      setError("Minimal 1 SKU harus memiliki kuantitas penerimaan > 0.");
      return;
    }

    const res = await fetch("/api/production/receiving", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        idempotency_key: `wh-rcv-${po.id}-${Date.now()}`,
        production_order_id: po.id,
        receiving_date: new Date().toISOString().slice(0, 10),
        inspection_notes: notes[po.id] || "Verifikasi penerimaan barang produksi di Warehouse Stock In",
        leftover_fabric_returned_qty: 0,
        items,
      }),
    });
    const json = await res.json().catch(() => ({}));
    setSubmitting(null);
    if (!res.ok) {
      setError(json.error ?? "Gagal memverifikasi penerimaan Production Order");
      return;
    }
    setSuccessMsg(
      `Penerimaan ${json.receiving_no ?? ""} untuk ${po.po_number} berhasil diverifikasi (+${json.good_qty ?? 0} pcs masuk Stock In Warehouse).`
    );
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <PackageCheck className="h-4 w-4 text-emerald-600" />
          Penerimaan Barang Jadi dari Production ({orders.length} PO)
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Klik baris Production Order untuk melihat detail SKU dan memverifikasi penerimaan parsial/penuh ke stok Warehouse.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700">
            {successMsg}
          </div>
        )}

        <div className="border border-border rounded-xl overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 border-b border-border text-muted-foreground">
              <tr>
                <th className="text-left px-4 py-2.5">Nomor PO</th>
                <th className="text-left px-4 py-2.5">Produk &amp; SKU</th>
                <th className="text-right px-3 py-2.5">Direncanakan</th>
                <th className="text-right px-3 py-2.5">Sudah Diterima</th>
                <th className="text-right px-3 py-2.5">Belum Diterima</th>
                <th className="text-left px-4 py-2.5">Status Penerimaan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                    Belum ada Production Order aktif yang menunggu penerimaan barang jadi.
                  </td>
                </tr>
              ) : (
                orders.map((po) => {
                  const isOpen = expandedId === po.id;
                  const unreceived = Math.max(
                    0,
                    po.target_qty - po.good_received_qty - po.defect_qty - po.shortage_qty
                  );
                  const productNames = Array.from(new Set(po.items.map((i) => i.product_name))).join(", ");
                  const skus = po.items.map((i) => i.sku).join(", ");
                  return (
                    <Fragment key={po.id}>
                      <tr
                        onClick={() => toggleExpand(po)}
                        className="cursor-pointer hover:bg-muted/30 transition-colors"
                      >
                        <td className="px-4 py-3 font-mono font-bold flex items-center gap-1.5">
                          {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                          {po.po_number}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium">{productNames || "-"}</p>
                          <p className="font-mono text-[11px] text-muted-foreground">
                            {skus} · Vendor: {po.vendor_name}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">{po.target_qty} pcs</td>
                        <td className="px-3 py-3 text-right font-bold text-emerald-600 tabular-nums">
                          {po.good_received_qty}/{po.target_qty} pcs
                        </td>
                        <td className="px-3 py-3 text-right font-semibold text-amber-600 tabular-nums">
                          {unreceived} pcs
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={unreceived === 0 ? "default" : "secondary"}>
                            {unreceived === 0 ? "Selesai Diterima" : po.status}
                          </Badge>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr key={`${po.id}-detail`}>
                          <td colSpan={6} className="bg-muted/20 p-4 border-t border-border/60">
                            <div className="space-y-3">
                              <table className="w-full text-xs border border-border rounded-lg overflow-hidden bg-background">
                                <thead className="bg-muted/40 border-b border-border">
                                  <tr>
                                    <th className="text-left px-3 py-2">Produk &amp; Varian</th>
                                    <th className="text-left px-3 py-2">SKU</th>
                                    <th className="text-right px-2 py-2">Rencana</th>
                                    <th className="text-right px-2 py-2">Dikirim CMT</th>
                                    <th className="text-right px-2 py-2">Diterima</th>
                                    <th className="text-right px-2 py-2">Kurang</th>
                                    <th className="text-right px-2 py-2">Rusak</th>
                                    <th className="text-right px-2 py-2">Verifikasi Layak Jual</th>
                                    <th className="text-right px-2 py-2">Cacat Baru</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border/50">
                                  {po.items.map((it) => {
                                    const rem = Math.max(0, it.target_qty - it.good_received_qty - it.defect_qty - it.shortage_qty);
                                    const rowIn = inputs[po.id]?.[it.id] ?? {
                                      sent: "",
                                      received: "",
                                      good: "",
                                      defect: "",
                                      shortage: "",
                                    };
                                    return (
                                      <tr key={it.id}>
                                        <td className="px-3 py-2">{it.product_name} ({it.color}/{it.size})</td>
                                        <td className="px-3 py-2 font-mono">{it.sku}</td>
                                        <td className="px-2 py-2 text-right tabular-nums">{it.target_qty}</td>
                                        <td className="px-2 py-2 text-right tabular-nums">{it.cmt_dispatched_qty}</td>
                                        <td className="px-2 py-2 text-right font-semibold text-emerald-600 tabular-nums">
                                          {it.good_received_qty}/{it.target_qty}
                                        </td>
                                        <td className="px-2 py-2 text-right tabular-nums">{it.shortage_qty}</td>
                                        <td className="px-2 py-2 text-right tabular-nums">{it.defect_qty}</td>
                                        <td className="px-2 py-2 text-right">
                                          <input
                                            type="number"
                                            min="0"
                                            max={rem}
                                            placeholder={`Maks ${rem}`}
                                            disabled={rem <= 0}
                                            value={rowIn.good}
                                            onChange={(e) =>
                                              setInputs((prev) => ({
                                                ...prev,
                                                [po.id]: {
                                                  ...(prev[po.id] ?? {}),
                                                  [it.id]: {
                                                    ...rowIn,
                                                    good: e.target.value,
                                                    received: String(Number(e.target.value || 0) + Number(rowIn.defect || 0)),
                                                    sent: String(Number(e.target.value || 0) + Number(rowIn.defect || 0)),
                                                  },
                                                },
                                              }))
                                            }
                                            className="w-16 h-7 rounded border border-border px-1.5 text-right tabular-nums"
                                          />
                                        </td>
                                        <td className="px-2 py-2 text-right">
                                          <input
                                            type="number"
                                            min="0"
                                            max={rem}
                                            placeholder="0"
                                            disabled={rem <= 0}
                                            value={rowIn.defect}
                                            onChange={(e) =>
                                              setInputs((prev) => ({
                                                ...prev,
                                                [po.id]: {
                                                  ...(prev[po.id] ?? {}),
                                                  [it.id]: {
                                                    ...rowIn,
                                                    defect: e.target.value,
                                                    received: String(Number(rowIn.good || 0) + Number(e.target.value || 0)),
                                                    sent: String(Number(rowIn.good || 0) + Number(e.target.value || 0)),
                                                  },
                                                },
                                              }))
                                            }
                                            className="w-16 h-7 rounded border border-border px-1.5 text-right tabular-nums"
                                          />
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                              {unreceived > 0 && (
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <input
                                    placeholder="Catatan QC / penerimaan Warehouse..."
                                    value={notes[po.id] ?? ""}
                                    onChange={(e) => setNotes({ ...notes, [po.id]: e.target.value })}
                                    className="flex-1 min-w-[200px] h-8 rounded-lg border border-border bg-background px-3 text-xs"
                                  />
                                  <Button
                                    size="sm"
                                    disabled={submitting === po.id}
                                    onClick={() => requestConfirmReceiving(po)}
                                  >
                                    {submitting === po.id
                                      ? "Memverifikasi..."
                                      : "Verifikasi & Tambah ke Stok Warehouse"}
                                  </Button>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </CardContent>

      <ConfirmActionDialog
        open={Boolean(confirmPo)}
        onCancel={() => setConfirmPo(null)}
        onConfirm={executeConfirmReceiving}
        loading={Boolean(submitting)}
        title={`Konfirmasi Penerimaan ${confirmPo?.po_number ?? ""}?`}
        description="Stok Warehouse dan status penerimaan Production Order akan diperbarui secara atomik."
        confirmLabel="Ya, Terima ke Gudang"
      />
    </Card>
  );
}
