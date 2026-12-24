"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, PackageCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/kit/confirm-dialog";

export interface WarehouseAllocationRow {
  id: string;
  production_order_item_id: string;
  vendor_id: string;
  vendor_name: string;
  sku: string;
  product_name: string;
  color: string;
  size: string;
  allocated_qty: number;
  good_received_qty: number;
  defect_qty: number;
  shortage_qty: number;
}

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
  allocations?: WarehouseAllocationRow[];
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
  // Keyed by [po.id][rowKey] where rowKey is allocation.id (preferred) or item.id (fallback)
  const [inputs, setInputs] = useState<
    Record<string, Record<string, { good: string; defect: string }>>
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
      const poInputs: Record<string, { good: string; defect: string }> = {};
      const allocs = po.allocations ?? [];
      if (allocs.length > 0) {
        for (const al of allocs) {
          poInputs[al.id] = { good: "", defect: "" };
        }
      } else {
        for (const it of po.items) {
          poInputs[it.id] = { good: "", defect: "" };
        }
      }
      setInputs((prev) => ({ ...prev, [po.id]: poInputs }));
    }
  }

  function buildPayloadItems(po: WarehousePoRow) {
    const poIn = inputs[po.id] ?? {};
    const allocs = po.allocations ?? [];

    if (allocs.length > 0) {
      const list = [];
      for (const al of allocs) {
        const row = poIn[al.id] ?? { good: "", defect: "" };
        const good = Number(row.good || 0);
        const defect = Number(row.defect || 0);
        const totalNew = good + defect;
        if (totalNew <= 0) continue;
        const rem = Math.max(0, al.allocated_qty - al.good_received_qty - al.defect_qty - al.shortage_qty);
        if (totalNew > rem) {
          return {
            error: `Penerimaan ${al.vendor_name} · ${al.sku} (${totalNew} pcs) melebihi sisa alokasi (${rem} pcs).`,
            items: [],
          };
        }
        list.push({
          production_order_item_id: al.production_order_item_id,
          sewing_allocation_id: al.id,
          vendor_id: al.vendor_id,
          sent_by_vendor_qty: totalNew,
          received_qty: totalNew,
          good_qty: good,
          defect_qty: defect,
          shortage_qty: 0,
          unit_cost_applied: 0,
        });
      }
      return { error: null, items: list };
    }

    const list = [];
    for (const it of po.items) {
      const row = poIn[it.id] ?? { good: "", defect: "" };
      const good = Number(row.good || 0);
      const defect = Number(row.defect || 0);
      const totalNew = good + defect;
      if (totalNew <= 0) continue;
      const rem = Math.max(0, it.target_qty - it.good_received_qty - it.defect_qty - it.shortage_qty);
      if (totalNew > rem) {
        return {
          error: `Penerimaan SKU ${it.sku} (${totalNew} pcs) melebihi sisa (${rem} pcs).`,
          items: [],
        };
      }
      list.push({
        production_order_item_id: it.id,
        sent_by_vendor_qty: totalNew,
        received_qty: totalNew,
        good_qty: good,
        defect_qty: defect,
        shortage_qty: 0,
        unit_cost_applied: 0,
      });
    }
    return { error: null, items: list };
  }

  function requestConfirmReceiving(po: WarehousePoRow) {
    setError(null);
    setSuccessMsg(null);
    const built = buildPayloadItems(po);
    if (built.error) {
      setError(built.error);
      return;
    }
    if (built.items.length === 0) {
      setError("Minimal 1 baris vendor/SKU harus memiliki kuantitas penerimaan (Good atau Defect > 0).");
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

    const built = buildPayloadItems(po);
    if (built.error || built.items.length === 0) {
      setSubmitting(null);
      setError(built.error ?? "Minimal 1 SKU harus memiliki kuantitas penerimaan > 0.");
      return;
    }

    const res = await fetch("/api/production/receiving", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        idempotency_key: `wh-rcv-${po.id}-${Date.now()}`,
        production_order_id: po.id,
        receiving_date: new Date().toISOString().slice(0, 10),
        inspection_notes: notes[po.id] || "Penerimaan hasil jahitan di Warehouse Stock In",
        leftover_fabric_returned_qty: 0,
        items: built.items,
      }),
    });
    const json = await res.json().catch(() => ({}));
    setSubmitting(null);
    if (!res.ok) {
      setError(json.error ?? "Gagal memverifikasi penerimaan Production Order");
      return;
    }
    setInputs((prev) => ({ ...prev, [po.id]: {} }));
    setSuccessMsg(
      `Penerimaan ${json.receiving_no ?? ""} untuk ${po.po_number} berhasil dicatat (+${json.good_qty ?? 0} Good masuk Finished Goods${json.defect_qty ? `, ${json.defect_qty} Defect dicatat terpisah` : ""}).`
    );
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <PackageCheck className="h-4 w-4 text-emerald-600" />
          Penerimaan Hasil Penjahitan dari Production ({orders.length} PO)
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Menampilkan Production Order yang sudah selesai cutting &amp; dialokasikan ke vendor penjahitan. Input Good masuk ke Finished Goods; Defect dicatat terpisah.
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
                <th className="text-left px-4 py-2.5">Vendor Penjahitan &amp; SKU</th>
                <th className="text-right px-3 py-2.5">Total Alokasi</th>
                <th className="text-right px-3 py-2.5">Total Diterima (Good/Defect)</th>
                <th className="text-right px-3 py-2.5">Sisa Alokasi</th>
                <th className="text-left px-4 py-2.5">Status Penerimaan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                    Belum ada Production Order yang siap diterima dari penjahitan.
                  </td>
                </tr>
              ) : (
                orders.map((po) => {
                  const isOpen = expandedId === po.id;
                  const allocs = po.allocations ?? [];
                  const totalAlloc =
                    allocs.length > 0
                      ? allocs.reduce((s, a) => s + a.allocated_qty, 0)
                      : po.target_qty;
                  const totalReceived = po.good_received_qty + po.defect_qty + po.shortage_qty;
                  const unreceived = Math.max(0, totalAlloc - totalReceived);
                  const productNames = Array.from(new Set(po.items.map((i) => i.product_name))).join(", ");
                  const skus = po.items.map((i) => i.sku).join(", ");
                  const isCompleted = unreceived === 0 && totalReceived > 0;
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
                            Vendor: {po.vendor_name} · {skus}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">{totalAlloc} pcs</td>
                        <td className="px-3 py-3 text-right font-bold text-emerald-600 tabular-nums">
                          {totalReceived}/{totalAlloc} pcs
                          {po.defect_qty > 0 && (
                            <span className="block text-[10px] font-normal text-rose-600">
                              Good: {po.good_received_qty} · Defect: {po.defect_qty}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-semibold text-amber-600 tabular-nums">
                          {unreceived} pcs
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={isCompleted ? "default" : "secondary"}>
                            {isCompleted
                              ? `${totalReceived}/${totalAlloc} pcs — Completed`
                              : totalReceived > 0
                              ? `${totalReceived}/${totalAlloc} pcs — Partial`
                              : "Siap Diterima"}
                          </Badge>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr key={`${po.id}-detail`}>
                          <td colSpan={6} className="bg-muted/20 p-4 border-t border-border/60">
                            <div className="space-y-3">
                              {allocs.length > 0 ? (
                                <table className="w-full text-xs border border-border rounded-lg overflow-hidden bg-background">
                                  <thead className="bg-muted/40 border-b border-border">
                                    <tr>
                                      <th className="text-left px-3 py-2">Vendor Penjahitan</th>
                                      <th className="text-left px-3 py-2">SKU &amp; Varian</th>
                                      <th className="text-right px-2 py-2">Alokasi</th>
                                      <th className="text-right px-2 py-2">Good</th>
                                      <th className="text-right px-2 py-2">Defect</th>
                                      <th className="text-right px-2 py-2">Sisa</th>
                                      <th className="text-left px-2 py-2">Status</th>
                                      <th className="text-right px-2 py-2">Input Good</th>
                                      <th className="text-right px-2 py-2">Input Defect</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-border/50">
                                    {allocs.map((al) => {
                                      const tot = al.good_received_qty + al.defect_qty + al.shortage_qty;
                                      const rem = Math.max(0, al.allocated_qty - tot);
                                      const done = rem === 0 && al.allocated_qty > 0;
                                      const rowIn = inputs[po.id]?.[al.id] ?? { good: "", defect: "" };
                                      return (
                                        <tr key={al.id}>
                                          <td className="px-3 py-2 font-medium">{al.vendor_name}</td>
                                          <td className="px-3 py-2">
                                            <span className="font-mono font-semibold">{al.sku}</span>{" "}
                                            <span className="text-muted-foreground">
                                              ({al.product_name} · {al.color}/{al.size})
                                            </span>
                                          </td>
                                          <td className="px-2 py-2 text-right tabular-nums">{al.allocated_qty}</td>
                                          <td className="px-2 py-2 text-right font-semibold text-emerald-600 tabular-nums">
                                            {al.good_received_qty}
                                          </td>
                                          <td className="px-2 py-2 text-right text-rose-600 tabular-nums">
                                            {al.defect_qty}
                                          </td>
                                          <td className="px-2 py-2 text-right font-semibold text-amber-600 tabular-nums">
                                            {rem}
                                          </td>
                                          <td className="px-2 py-2">
                                            <Badge variant={done ? "default" : "secondary"} className="text-[10px]">
                                              {done
                                                ? `${tot}/${al.allocated_qty} — Completed`
                                                : tot > 0
                                                ? `${tot}/${al.allocated_qty} — Partial`
                                                : "Menunggu"}
                                            </Badge>
                                          </td>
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
                                                    [al.id]: { ...rowIn, good: e.target.value },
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
                                              placeholder="Defect"
                                              disabled={rem <= 0}
                                              value={rowIn.defect}
                                              onChange={(e) =>
                                                setInputs((prev) => ({
                                                  ...prev,
                                                  [po.id]: {
                                                    ...(prev[po.id] ?? {}),
                                                    [al.id]: { ...rowIn, defect: e.target.value },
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
                              ) : (
                                <table className="w-full text-xs border border-border rounded-lg overflow-hidden bg-background">
                                  <thead className="bg-muted/40 border-b border-border">
                                    <tr>
                                      <th className="text-left px-3 py-2">Produk &amp; Varian</th>
                                      <th className="text-left px-3 py-2">SKU</th>
                                      <th className="text-right px-2 py-2">Alokasi</th>
                                      <th className="text-right px-2 py-2">Good</th>
                                      <th className="text-right px-2 py-2">Defect</th>
                                      <th className="text-right px-2 py-2">Sisa</th>
                                      <th className="text-right px-2 py-2">Input Good</th>
                                      <th className="text-right px-2 py-2">Input Defect</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-border/50">
                                    {po.items.map((it) => {
                                      const rem = Math.max(
                                        0,
                                        it.target_qty - it.good_received_qty - it.defect_qty - it.shortage_qty
                                      );
                                      const rowIn = inputs[po.id]?.[it.id] ?? { good: "", defect: "" };
                                      return (
                                        <tr key={it.id}>
                                          <td className="px-3 py-2">
                                            {it.product_name} ({it.color}/{it.size})
                                          </td>
                                          <td className="px-3 py-2 font-mono">{it.sku}</td>
                                          <td className="px-2 py-2 text-right tabular-nums">{it.target_qty}</td>
                                          <td className="px-2 py-2 text-right font-semibold text-emerald-600 tabular-nums">
                                            {it.good_received_qty}
                                          </td>
                                          <td className="px-2 py-2 text-right text-rose-600 tabular-nums">{it.defect_qty}</td>
                                          <td className="px-2 py-2 text-right font-semibold text-amber-600 tabular-nums">{rem}</td>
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
                                                    [it.id]: { ...rowIn, good: e.target.value },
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
                                              placeholder="Defect"
                                              disabled={rem <= 0}
                                              value={rowIn.defect}
                                              onChange={(e) =>
                                                setInputs((prev) => ({
                                                  ...prev,
                                                  [po.id]: {
                                                    ...(prev[po.id] ?? {}),
                                                    [it.id]: { ...rowIn, defect: e.target.value },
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
                              )}

                              {unreceived > 0 && (
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <input
                                    placeholder="Catatan penerimaan Warehouse..."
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
                                      ? "Menyimpan..."
                                      : "Catat Penerimaan (Good → Finished Goods)"}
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
        description="Produk Good akan masuk ke Inventory Finished Goods, Defect dicatat terpisah, dan progres Production Order diperbarui otomatis."
        confirmLabel="Ya, Terima ke Gudang"
      />
    </Card>
  );
}
