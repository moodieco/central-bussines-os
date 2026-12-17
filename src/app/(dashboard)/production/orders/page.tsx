"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Plus, Search, Settings2, Trash2, X } from "lucide-react";
import { PageHeader } from "@/components/kit/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionDialog, DateInputDDMMYY } from "@/components/kit/confirm-dialog";
import { formatDate, formatIDR } from "@/lib/core/format";
import {
  ProductionOrderWorkflowModal,
  type PoRow,
} from "@/components/production/ProductionOrderWorkflowModal";

interface VendorOpt {
  id: string;
  name: string;
  vendor_category?: "production" | "cutter" | "fabric";
  work_type: string;
  sewing_rate: number;
}

interface FabricOpt {
  id: string;
  name: string;
  color: string;
  unit: string;
  available_qty?: number;
}

interface VariantOpt {
  id: string;
  product_id?: string;
  sku: string;
  color: string;
  size: string;
  products?: { name: string } | Array<{ name: string }>;
}

interface TariffProductRow {
  id: string;
  sku_prefix: string;
  name: string;
  product_variants?: Array<{ id: string }>;
}

type StageCardKey = "planned" | "cuttingDone" | "sewing" | "received" | "pending";

function colorMatches(a?: string | null, b?: string | null): boolean {
  const ca = (a ?? "").trim().toLowerCase();
  const cb = (b ?? "").trim().toLowerCase();
  if (!ca || !cb) return false;
  return ca === cb || ca.includes(cb) || cb.includes(ca);
}

function getCanonicalPoStatus(o: PoRow): {
  code: "PENDING" | "CUTTING" | "JAHIT" | "RECEIVE" | "COMPLETE" | "CANCELLED";
  label: string;
  badgeClass: string;
} {
  if (o.status === "CANCELLED") {
    return {
      code: "CANCELLED",
      label: "Dibatalkan",
      badgeClass: "bg-rose-500/15 text-rose-700 border-rose-400/50",
    };
  }
  const target = Number(o.target_qty || 0);
  const good = Number(o.good_received_qty || 0);
  const accounted = good + Number(o.defect_qty ?? 0) + Number(o.shortage_qty ?? 0);
  if (o.status === "RECEIVED_BY_WAREHOUSE" || (target > 0 && accounted >= target)) {
    return {
      code: "COMPLETE",
      label: `Complete (${good}/${target})`,
      badgeClass: "bg-emerald-600 text-white border-emerald-600 font-semibold",
    };
  }
  if (o.status === "PARTIALLY_RECEIVED" || (good > 0 && accounted < target)) {
    return {
      code: "RECEIVE",
      label: `Receive (${good}/${target})`,
      badgeClass: "bg-emerald-500/15 text-emerald-700 border-emerald-400/60 dark:text-emerald-300",
    };
  }
  if (
    ["CMT_PENDING_VERIFY", "IN_PRODUCTION", "PARTIALLY_COMPLETED", "COMPLETED"].includes(o.status) ||
    Number(o.cmt_dispatched_qty ?? 0) > 0 ||
    Number(o.in_production_qty ?? 0) > 0 ||
    Number(o.completed_sewing_qty ?? 0) > 0
  ) {
    return {
      code: "JAHIT",
      label: "Jahit",
      badgeClass: "bg-sky-500/15 text-sky-700 border-sky-400/50 dark:text-sky-300",
    };
  }
  if (
    ["CUTTING_PENDING_VERIFY", "IN_CUTTING", "CUTTING_COMPLETED"].includes(o.status) ||
    Number(o.cutting_sent_fabric_qty ?? 0) > 0 ||
    Number(o.dispatched_fabric_qty ?? 0) > 0 ||
    Number(o.cut_completed_qty ?? 0) > 0
  ) {
    return {
      code: "CUTTING",
      label: "Cutting",
      badgeClass: "bg-amber-400/20 text-amber-800 border-amber-400/60 dark:text-amber-300",
    };
  }
  return {
    code: "PENDING",
    label: "Order Pending",
    badgeClass: "bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 border-zinc-300 dark:border-zinc-700",
  };
}

export default function ProductionOrdersPage() {
  const [orders, setOrders] = useState<PoRow[]>([]);
  const [vendors, setVendors] = useState<VendorOpt[]>([]);
  const [fabrics, setFabrics] = useState<FabricOpt[]>([]);
  const [variants, setVariants] = useState<VariantOpt[]>([]);
  const [tariffs, setTariffs] = useState<Record<string, { cutting_rate: number; sewing_rate: number }>>({});
  const [tariffProducts, setTariffProducts] = useState<TariffProductRow[]>([]);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selectedStageCard, setSelectedStageCard] = useState<StageCardKey | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [showTariffModal, setShowTariffModal] = useState(false);
  const [tariffDraft, setTariffDraft] = useState<Record<string, { cutting_rate: string; sewing_rate: string }>>({});
  const [savingTariff, setSavingTariff] = useState(false);
  const [confirmSaveTariff, setConfirmSaveTariff] = useState(false);
  const [confirmCreatePo, setConfirmCreatePo] = useState(false);
  const [savingPo, setSavingPo] = useState(false);
  const [expandedPoIds, setExpandedPoIds] = useState<Record<string, boolean>>({});

  const [activePo, setActivePo] = useState<{
    po: PoRow;
    tab: "cutting" | "cmt" | "receiving" | "surat-jalan";
  } | null>(null);
  const [skuDetailPo, setSkuDetailPo] = useState<PoRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [form, setForm] = useState({
    order_date: new Date().toISOString().slice(0, 10),
    target_date: "",
    cutter_vendor_id: "",
    vendor_id: "",
    notes: "",
    items: [{ fabric_id: "", estimated_fabric_qty: "", variant_id: "", target_qty: "" }],
  });

  async function load() {
    setError(null);
    const [oRes, vRes, fRes, varRes, tRes] = await Promise.all([
      fetch("/api/production/orders"),
      fetch("/api/production/vendors"),
      fetch("/api/production/fabrics"),
      fetch("/api/variants"),
      fetch("/api/production/tariffs"),
    ]);

    const [oJson, vJson, fJson, varJson, tJson] = await Promise.all([
      oRes.json(),
      vRes.json(),
      fRes.json(),
      varRes.json(),
      tRes.json(),
    ]);

    if (!oRes.ok) {
      setError(oJson.error ?? "Gagal memuat daftar Production Orders");
    } else if (!tRes.ok) {
      setError(tJson.error ?? "Gagal memuat daftar tarif produk");
    }

    const nextOrders: PoRow[] = oJson.orders ?? [];
    setOrders(nextOrders);
    setVendors(vJson.vendors ?? []);
    setFabrics(fJson.fabrics ?? []);
    setVariants(varJson.variants ?? []);
    setTariffs(tJson.tariffs ?? oJson.tariffs ?? {});
    setTariffProducts(tJson.products ?? []);

    setActivePo((prev) => {
      if (!prev) return null;
      const updated = nextOrders.find((x) => x.id === prev.po.id);
      return updated ? { po: updated, tab: prev.tab } : null;
    });
  }

  useEffect(() => {
    load();
  }, []);

  const variantToProductMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of tariffProducts) {
      for (const pv of p.product_variants ?? []) {
        m.set(pv.id, p.id);
      }
    }
    return m;
  }, [tariffProducts]);

  const cutterVendors = useMemo(() => {
    const cutters = vendors.filter((v) => v.vendor_category === "cutter");
    return cutters.length > 0 ? cutters : vendors;
  }, [vendors]);

  const sewingVendors = useMemo(() => {
    const sewers = vendors.filter((v) => v.vendor_category === "production" || !v.vendor_category);
    return sewers.length > 0 ? sewers : vendors;
  }, [vendors]);

  const estimatedOrderCost = useMemo(() => {
    let cutting = 0;
    let sewing = 0;
    for (const row of form.items) {
      const qty = Number(row.target_qty || 0);
      if (!row.variant_id || qty <= 0) continue;
      const pid = variantToProductMap.get(row.variant_id) ?? variants.find((v) => v.id === row.variant_id)?.product_id ?? "";
      const t = tariffs[pid];
      if (t) {
        cutting += qty * Number(t.cutting_rate || 0);
        sewing += qty * Number(t.sewing_rate || 0);
      }
    }
    return { cutting, sewing, total: cutting + sewing };
  }, [form.items, tariffs, variantToProductMap, variants]);

  function openAddModal() {
    setError(null);
    setMsg(null);
    setForm({
      order_date: new Date().toISOString().slice(0, 10),
      target_date: "",
      cutter_vendor_id: "",
      vendor_id: "",
      notes: "",
      items: [{ fabric_id: "", estimated_fabric_qty: "", variant_id: "", target_qty: "" }],
    });
    setShowAdd(true);
  }

  function openTariffModal() {
    const draft: Record<string, { cutting_rate: string; sewing_rate: string }> = {};
    for (const p of tariffProducts) {
      const t = tariffs[p.id];
      draft[p.id] = {
        cutting_rate: t && t.cutting_rate > 0 ? String(t.cutting_rate) : "",
        sewing_rate: t && t.sewing_rate > 0 ? String(t.sewing_rate) : "",
      };
    }
    setTariffDraft(draft);
    setShowTariffModal(true);
  }

  function requestSaveTariffs(e: React.FormEvent) {
    e.preventDefault();
    setConfirmSaveTariff(true);
  }

  async function executeSaveTariffs() {
    setConfirmSaveTariff(false);
    setSavingTariff(true);
    setError(null);
    const payload = tariffProducts.map((p) => ({
      product_id: p.id,
      cutting_rate: Number(tariffDraft[p.id]?.cutting_rate || 0),
      sewing_rate: Number(tariffDraft[p.id]?.sewing_rate || 0),
    }));
    const res = await fetch("/api/production/tariffs", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tariffs: payload }),
    });
    const json = await res.json();
    setSavingTariff(false);
    if (!res.ok) {
      setError(json.error ?? "Gagal menyimpan tarif produksi");
      return;
    }
    setTariffs(json.tariffs ?? {});
    setShowTariffModal(false);
    setMsg("Daftar tarif potong & jahit per produk berhasil diperbarui.");
    await load();
  }

  function requestCreatePo(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);

    const validItems = form.items.filter(
      (it) => it.variant_id && Number(it.target_qty) > 0 && it.fabric_id
    );
    if (validItems.length === 0) {
      setError("Setiap baris wajib memilih Jenis Kain, SKU, dan Kuantitas Rencana (> 0).");
      return;
    }
    setConfirmCreatePo(true);
  }

  async function executeCreatePo() {
    setConfirmCreatePo(false);
    setSavingPo(true);

    const validItems = form.items
      .filter((it) => it.variant_id && Number(it.target_qty) > 0 && it.fabric_id)
      .map((it) => ({
        variant_id: it.variant_id,
        target_qty: Number(it.target_qty),
        fabric_id: it.fabric_id,
        estimated_fabric_qty: Number(it.estimated_fabric_qty || 0),
      }));

    const totalFab = validItems.reduce((s, i) => s + i.estimated_fabric_qty, 0);

    const res = await fetch("/api/production/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        idempotency_key: `po-${Date.now()}`,
        order_date: form.order_date,
        target_date: form.target_date || null,
        cutter_vendor_id: form.cutter_vendor_id || null,
        vendor_id: form.vendor_id,
        fabric_id: validItems[0].fabric_id,
        estimated_fabric_qty: totalFab,
        notes: form.notes || null,
        items: validItems,
      }),
    });
    const json = await res.json();
    setSavingPo(false);
    if (!res.ok) {
      setError(json.error ?? "Gagal membuat Production Order");
      return;
    }
    setShowAdd(false);
    setMsg(`Production Order baru ${json.order?.po_number} berhasil dibuat.`);
    await load();
  }

  const filtered = orders.filter((o) => {
    if (statusFilter) {
      const canonical = getCanonicalPoStatus(o).code;
      if (canonical !== statusFilter && o.status !== statusFilter) return false;
    }
    if (dateFrom && o.order_date < dateFrom) return false;
    if (dateTo && o.order_date > dateTo) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const matchPo = o.po_number.toLowerCase().includes(q);
      const matchVendor = (o.production_vendors?.name ?? "").toLowerCase().includes(q);
      const matchItem = o.production_order_items?.some(
        (it) =>
          it.sku.toLowerCase().includes(q) || it.product_name.toLowerCase().includes(q)
      );
      if (!matchPo && !matchVendor && !matchItem) return false;
    }
    return true;
  });

  const totals = filtered.reduce(
    (acc, o) => {
      acc.planned += Number(o.target_qty || 0);
      acc.cuttingDone += Number(o.cut_completed_qty ?? 0);
      acc.sewing += Number(o.in_production_qty || 0);
      acc.received += Number(o.good_received_qty || 0);
      acc.pending += Math.max(
        0,
        Number(o.target_qty || 0) -
          Number(o.good_received_qty || 0) -
          Number(o.defect_qty ?? 0) -
          Number(o.shortage_qty ?? 0)
      );
      return acc;
    },
    { planned: 0, cuttingDone: 0, sewing: 0, received: 0, pending: 0 }
  );

  const stageOrders = useMemo(() => {
    if (!selectedStageCard) return [];
    return filtered.filter((o) => {
      if (selectedStageCard === "planned") return Number(o.target_qty || 0) > 0;
      if (selectedStageCard === "cuttingDone") return Number(o.cut_completed_qty ?? 0) > 0;
      if (selectedStageCard === "sewing") return Number(o.in_production_qty || 0) > 0;
      if (selectedStageCard === "received") return Number(o.good_received_qty || 0) > 0;
      const pend = Math.max(
        0,
        Number(o.target_qty || 0) -
          Number(o.good_received_qty || 0) -
          Number(o.defect_qty ?? 0) -
          Number(o.shortage_qty ?? 0)
      );
      return pend > 0;
    });
  }, [filtered, selectedStageCard]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          title="Production Orders"
          description="Pusat pengelolaan alur Produksi: Pemotongan → Penjahitan CMT → Penerimaan Warehouse & Surat Jalan."
        />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={openTariffModal}>
            <Settings2 className="h-4 w-4 mr-1.5" /> Tarif
          </Button>
          <Button onClick={openAddModal}>
            <Plus className="h-4 w-4 mr-1.5" /> Add Production Order
          </Button>
        </div>
      </div>

      {/* Ringkasan Produksi Clickable Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { key: "planned" as const, label: "Total Direncanakan", val: totals.planned, color: "" },
          { key: "cuttingDone" as const, label: "Selesai Dipotong", val: totals.cuttingDone, color: "text-amber-600" },
          { key: "sewing" as const, label: "Sedang Dijahit (CMT)", val: totals.sewing, color: "text-blue-600" },
          { key: "received" as const, label: "Diterima Warehouse", val: totals.received, color: "text-emerald-600" },
          { key: "pending" as const, label: "Belum Diterima", val: totals.pending, color: "text-rose-600" },
        ].map((card) => {
          const active = selectedStageCard === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setSelectedStageCard(active ? null : card.key)}
              className="text-left focus:outline-none"
            >
              <Card
                className={`transition-all cursor-pointer ${
                  active ? "ring-2 ring-primary border-primary" : "hover:border-primary/40"
                }`}
              >
                <CardContent className="p-4">
                  <p className="text-xs text-muted-foreground">{card.label}</p>
                  <p className={`text-xl font-bold tabular-nums ${card.color}`}>
                    {card.val.toLocaleString("id-ID")} pcs
                  </p>
                </CardContent>
              </Card>
            </button>
          );
        })}
      </div>

      {/* Breakdown PO per Stage when Card Clicked */}
      {selectedStageCard && (
        <Card className="border-primary/40">
          <CardHeader className="flex flex-row items-center justify-between py-3">
            <CardTitle className="text-sm">
              Detail PO:{" "}
              {selectedStageCard === "planned"
                ? "Total Direncanakan"
                : selectedStageCard === "cuttingDone"
                ? "Selesai Dipotong"
                : selectedStageCard === "sewing"
                ? "Sedang Dijahit (CMT)"
                : selectedStageCard === "received"
                ? "Diterima Warehouse"
                : "Belum Diterima"}{" "}
              ({stageOrders.length} PO)
            </CardTitle>
            <Button size="sm" variant="ghost" onClick={() => setSelectedStageCard(null)}>
              Tutup
            </Button>
          </CardHeader>
          <CardContent className="pt-0">
            {stageOrders.length === 0 ? (
              <p className="text-xs text-muted-foreground py-2">Tidak ada PO pada tahap ini.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {stageOrders.map((o) => {
                  const qty =
                    selectedStageCard === "planned"
                      ? o.target_qty
                      : selectedStageCard === "cuttingDone"
                      ? o.cut_completed_qty ?? 0
                      : selectedStageCard === "sewing"
                      ? o.in_production_qty
                      : selectedStageCard === "received"
                      ? o.good_received_qty
                      : Math.max(
                          0,
                          o.target_qty -
                            Number(o.good_received_qty || 0) -
                            Number(o.defect_qty ?? 0) -
                            Number(o.shortage_qty ?? 0)
                        );
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() =>
                        setActivePo({
                          po: o,
                          tab:
                            selectedStageCard === "sewing"
                              ? "cmt"
                              : selectedStageCard === "received" || selectedStageCard === "pending"
                              ? "receiving"
                              : "cutting",
                        })
                      }
                      className="p-3 rounded-xl border border-border bg-muted/20 hover:bg-muted/40 flex items-center justify-between text-xs text-left"
                    >
                      <div>
                        <p className="font-mono font-semibold">{o.po_number}</p>
                        <p className="text-muted-foreground">
                          {formatDate(o.order_date)} · {o.production_vendors?.name ?? "-"}
                        </p>
                      </div>
                      <Badge variant="secondary" className="font-mono">
                        {qty.toLocaleString("id-ID")} pcs
                      </Badge>
                    </button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Filter & Search Bar with Date Range */}
      <div className="flex flex-wrap items-center gap-3 p-4 rounded-2xl bg-card border border-border">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-2.5" />
          <input
            placeholder="Cari Nomor PO, Produk, SKU, atau Vendor..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-9 pl-9 pr-3 rounded-lg border border-border bg-background text-sm"
          />
        </div>
        <div className="flex items-center gap-1.5 text-xs">
          <DateInputDDMMYY
            value={dateFrom}
            onChange={(v) => setDateFrom(v)}
            className="w-36"
          />
          <span className="text-muted-foreground">s/d</span>
          <DateInputDDMMYY
            value={dateTo}
            onChange={(v) => setDateTo(v)}
            className="w-36"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-lg border border-border bg-background px-3 text-sm"
        >
          <option value="">Semua Status</option>
          <option value="PENDING">Order Pending (Putih)</option>
          <option value="CUTTING">Cutting (Kuning)</option>
          <option value="JAHIT">Jahit / CMT (Biru)</option>
          <option value="RECEIVE">Receive Parsial (Hijau Tipis)</option>
          <option value="COMPLETE">Complete (Hijau)</option>
        </select>
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-600">{error}</div>}
      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-700">{msg}</div>}

      {/* Production Orders Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daftar Production Orders ({filtered.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 border-b border-border text-muted-foreground whitespace-nowrap">
              <tr>
                <th className="text-left px-3 py-3 w-8" />
                <th className="text-left px-3 py-3">Kode PO</th>
                <th className="text-left px-3 py-3">Tgl Order</th>
                <th className="text-left px-3 py-3">Vendor CMT</th>
                <th className="text-left px-3 py-3">Rincian SKU</th>
                <th className="text-right px-3 py-3">Rencana</th>
                <th className="text-right px-3 py-3">Kain</th>
                <th className="text-right px-3 py-3">Potong</th>
                <th className="text-right px-3 py-3">Jahit (CMT/Selesai)</th>
                <th className="text-right px-3 py-3">Diterima</th>
                <th className="text-right px-3 py-3">Sisa</th>
                <th className="text-left px-3 py-3">Status</th>
                <th className="text-right px-4 py-3">Proses</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={13} className="px-4 py-10 text-center text-muted-foreground">
                    Tidak ada Production Order yang sesuai filter.
                  </td>
                </tr>
              ) : (
                filtered.map((o) => {
                  const unreceived = Math.max(
                    0,
                    o.target_qty -
                      Number(o.good_received_qty) -
                      Number(o.defect_qty ?? 0) -
                      Number(o.shortage_qty ?? 0)
                  );
                  const isExpanded = Boolean(expandedPoIds[o.id]);
                  const st = getCanonicalPoStatus(o);
                  const items = o.production_order_items ?? [];
                  return (
                    <Fragment key={o.id}>
                      <tr className="hover:bg-muted/20 whitespace-nowrap">
                        <td className="px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPoIds((prev) => ({ ...prev, [o.id]: !prev[o.id] }))
                            }
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md hover:bg-muted text-muted-foreground"
                            title={isExpanded ? "Minimize rincian SKU" : "Expand rincian SKU"}
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </td>
                        <td className="px-3 py-2.5 font-mono font-bold text-xs">{o.po_number}</td>
                        <td className="px-3 py-2.5 text-muted-foreground">{formatDate(o.order_date)}</td>
                        <td className="px-3 py-2.5">{o.production_vendors?.name ?? "-"}</td>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPoIds((prev) => ({ ...prev, [o.id]: !prev[o.id] }))
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-0.5 text-[11px] font-medium hover:bg-muted"
                          >
                            {items.length} SKU {isExpanded ? "(Tutup)" : "(Lihat)"}
                          </button>
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                          {o.target_qty} pcs
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {o.cutting_sent_fabric_qty ?? o.dispatched_fabric_qty ?? o.estimated_fabric_qty}{" "}
                          {o.fabric_items?.unit ?? "m"}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-amber-600 tabular-nums">
                          {o.cut_completed_qty ?? 0} pcs
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          <span>{o.cmt_dispatched_qty ?? 0}</span>
                          <span className="text-muted-foreground"> / </span>
                          <span className="text-emerald-600 font-semibold">{o.completed_sewing_qty}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setSkuDetailPo(o)}
                            className="font-bold text-emerald-600 hover:underline tabular-nums"
                            title="Klik untuk detail penerimaan per SKU"
                          >
                            {o.good_received_qty}/{o.target_qty} pcs
                          </button>
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-rose-600 tabular-nums">
                          {unreceived} pcs
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] whitespace-nowrap ${st.badgeClass}`}
                          >
                            {st.label}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setActivePo({ po: o, tab: "cutting" })}
                          >
                            Kelola Proses
                          </Button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-muted/25">
                          <td colSpan={13} className="px-6 py-3">
                            <div className="rounded-lg border border-border/80 bg-background overflow-x-auto">
                              <table className="w-full text-[11px]">
                                <thead className="bg-muted/40 border-b border-border text-muted-foreground whitespace-nowrap">
                                  <tr>
                                    <th className="text-left px-3 py-1.5">SKU</th>
                                    <th className="text-left px-3 py-1.5">Produk &amp; Varian</th>
                                    <th className="text-right px-3 py-1.5">Rencana</th>
                                    <th className="text-right px-3 py-1.5">Potong</th>
                                    <th className="text-right px-3 py-1.5">Kirim CMT</th>
                                    <th className="text-right px-3 py-1.5">Diterima</th>
                                    <th className="text-right px-3 py-1.5">Rusak/Kurang</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border/50">
                                  {items.map((it) => (
                                    <tr key={it.id} className="whitespace-nowrap">
                                      <td className="px-3 py-1.5 font-mono font-medium">{it.sku}</td>
                                      <td className="px-3 py-1.5">
                                        {it.product_name} ({it.color}/{it.size})
                                      </td>
                                      <td className="px-3 py-1.5 text-right tabular-nums">{it.target_qty} pcs</td>
                                      <td className="px-3 py-1.5 text-right tabular-nums text-amber-600 font-medium">
                                        {it.cut_completed_qty ?? 0} pcs
                                      </td>
                                      <td className="px-3 py-1.5 text-right tabular-nums">{it.cmt_dispatched_qty ?? 0} pcs</td>
                                      <td className="px-3 py-1.5 text-right tabular-nums text-emerald-600 font-semibold">
                                        {it.good_received_qty}/{it.target_qty} pcs
                                      </td>
                                      <td className="px-3 py-1.5 text-right tabular-nums text-rose-600">
                                        {it.defect_qty ?? 0} / {it.shortage_qty ?? 0}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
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
        </CardContent>
      </Card>

      {/* Add Production Order Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[1px]">
          <Card className="w-full max-w-3xl max-h-[90vh] overflow-y-auto">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Add Production Order</CardTitle>
              <Button size="sm" variant="ghost" onClick={() => setShowAdd(false)}>
                Tutup
              </Button>
            </CardHeader>
            <CardContent>
              <form onSubmit={requestCreatePo} className="space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs text-muted-foreground">Tanggal Order</label>
                    <DateInputDDMMYY
                      required
                      value={form.order_date}
                      onChange={(v) => setForm({ ...form, order_date: v })}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Target Selesai</label>
                    <DateInputDDMMYY
                      value={form.target_date}
                      onChange={(v) => setForm({ ...form, target_date: v })}
                      className="w-full"
                    />
                  </div>
                </div>

                {/* Vendor Pemotong above Vendor Penjahit Utama */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs text-muted-foreground">Pilih Vendor Pemotong</label>
                    <select
                      value={form.cutter_vendor_id}
                      onChange={(e) => setForm({ ...form, cutter_vendor_id: e.target.value })}
                      className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs"
                    >
                      <option value="">Pilih Vendor Pemotong (opsional)</option>
                      {cutterVendors.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.work_type})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Vendor Penjahit Utama (CMT) *</label>
                    <select
                      required
                      value={form.vendor_id}
                      onChange={(e) => setForm({ ...form, vendor_id: e.target.value })}
                      className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs"
                    >
                      <option value="">Pilih Vendor Penjahit Utama *</option>
                      {sewingVendors.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.work_type})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Per-row Kain + Estimasi Kain + SKU + Qty with Smart Color Matching */}
                <div className="space-y-2 border border-border rounded-xl p-3 bg-muted/15">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">
                      Daftar Kain, SKU &amp; Kuantitas Rencana ({form.items.length} baris)
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setForm({
                          ...form,
                          items: [
                            ...form.items,
                            { fabric_id: "", estimated_fabric_qty: "", variant_id: "", target_qty: "" },
                          ],
                        })
                      }
                    >
                      + Baris SKU
                    </Button>
                  </div>

                  {form.items.map((item, idx) => {
                    const chosenFabric = fabrics.find((f) => f.id === item.fabric_id);
                    const chosenVariant = variants.find((v) => v.id === item.variant_id);

                    const sortedFabrics = [...fabrics].sort((a, b) => {
                      if (!chosenVariant) return 0;
                      const ma = colorMatches(a.color, chosenVariant.color) ? 0 : 1;
                      const mb = colorMatches(b.color, chosenVariant.color) ? 0 : 1;
                      return ma - mb;
                    });

                    const sortedVariants = [...variants].sort((a, b) => {
                      if (!chosenFabric) return 0;
                      const ma = colorMatches(a.color, chosenFabric.color) ? 0 : 1;
                      const mb = colorMatches(b.color, chosenFabric.color) ? 0 : 1;
                      return ma - mb;
                    });

                    return (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center p-2 rounded-lg border border-border/60 bg-background">
                        <select
                          required
                          value={item.fabric_id}
                          onChange={(e) => {
                            const val = e.target.value;
                            setForm({
                              ...form,
                              items: form.items.map((row, i) => (i === idx ? { ...row, fabric_id: val } : row)),
                            });
                          }}
                          className="col-span-4 h-9 rounded-lg border border-border bg-background px-2 text-xs"
                        >
                          <option value="">Pilih Jenis Kain *</option>
                          {sortedFabrics.map((f) => {
                            const isMatch = chosenVariant && colorMatches(f.color, chosenVariant.color);
                            return (
                              <option key={f.id} value={f.id}>
                                {isMatch ? "★ " : ""}{f.name} ({f.color}, {f.unit})
                              </option>
                            );
                          })}
                        </select>

                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          required
                          placeholder="Est. Kain *"
                          value={item.estimated_fabric_qty}
                          onChange={(e) => {
                            const val = e.target.value;
                            setForm({
                              ...form,
                              items: form.items.map((row, i) =>
                                i === idx ? { ...row, estimated_fabric_qty: val } : row
                              ),
                            });
                          }}
                          className="col-span-2 h-9 rounded-lg border border-border bg-background px-2 text-xs"
                        />

                        <select
                          required
                          value={item.variant_id}
                          onChange={(e) => {
                            const val = e.target.value;
                            setForm({
                              ...form,
                              items: form.items.map((row, i) => (i === idx ? { ...row, variant_id: val } : row)),
                            });
                          }}
                          className="col-span-3 h-9 rounded-lg border border-border bg-background px-2 text-xs"
                        >
                          <option value="">Pilih SKU *</option>
                          {sortedVariants.map((v) => {
                            const pName = Array.isArray(v.products) ? v.products[0]?.name : v.products?.name;
                            const isMatch = chosenFabric && colorMatches(v.color, chosenFabric.color);
                            return (
                              <option key={v.id} value={v.id}>
                                {isMatch ? "★ " : ""}{v.sku} — {pName ?? ""} ({v.color}/{v.size})
                              </option>
                            );
                          })}
                        </select>

                        <input
                          type="number"
                          min="1"
                          required
                          placeholder="Qty (pcs) *"
                          value={item.target_qty}
                          onChange={(e) => {
                            const val = e.target.value;
                            setForm({
                              ...form,
                              items: form.items.map((row, i) => (i === idx ? { ...row, target_qty: val } : row)),
                            });
                          }}
                          className="col-span-2 h-9 rounded-lg border border-border bg-background px-2 text-xs"
                        />

                        <button
                          type="button"
                          onClick={() => {
                            if (form.items.length > 1) {
                              setForm({ ...form, items: form.items.filter((_, i) => i !== idx) });
                            } else {
                              setForm({
                                ...form,
                                items: [{ fabric_id: "", estimated_fabric_qty: "", variant_id: "", target_qty: "" }],
                              });
                            }
                          }}
                          title="Hapus baris"
                          className="col-span-1 flex justify-center text-rose-500 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Estimasi Total Biaya based on Tariffs */}
                <div className="p-3 rounded-xl border border-border bg-muted/30 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="font-semibold text-foreground">Estimasi Total Biaya Produksi (Berdasarkan Tarif Produk)</p>
                    <p className="text-muted-foreground">
                      Potong: {formatIDR(estimatedOrderCost.cutting)} · Jahit (CMT): {formatIDR(estimatedOrderCost.sewing)}
                    </p>
                  </div>
                  <span className="text-base font-bold tabular-nums">{formatIDR(estimatedOrderCost.total)}</span>
                </div>

                <textarea
                  placeholder="Catatan produksi"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full rounded-lg border border-border bg-background p-2.5 min-h-[60px]"
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setShowAdd(false)}>
                    Batal
                  </Button>
                  <Button type="submit">Simpan Production Order</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Modal Tarif Potong & Jahit per Produk */}
      {showTariffModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[1px]">
          <form
            onSubmit={requestSaveTariffs}
            className="w-full max-w-2xl rounded-2xl bg-card border border-border p-5 space-y-4 shadow-xl max-h-[85vh] flex flex-col"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-base">Daftar Tarif Potong &amp; Jahit per Produk</h3>
                <p className="text-xs text-muted-foreground">
                  Tarif seragam untuk semua warna/ukuran dalam produk yang sama. Digunakan untuk estimasi PO &amp; rekonsiliasi biaya Finance.
                </p>
              </div>
              <button type="button" onClick={() => setShowTariffModal(false)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>

            <div className="overflow-y-auto border border-border rounded-xl flex-1">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 border-b border-border text-muted-foreground sticky top-0">
                  <tr>
                    <th className="text-left px-3 py-2.5">Produk</th>
                    <th className="text-right px-3 py-2.5">Tarif Potong / pcs (Rp)</th>
                    <th className="text-right px-3 py-2.5">Tarif Jahit / pcs (Rp)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {tariffProducts.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-6 text-center text-muted-foreground">
                        Belum ada master produk.
                      </td>
                    </tr>
                  ) : (
                    tariffProducts.map((p) => (
                      <tr key={p.id}>
                        <td className="px-3 py-2 font-medium">
                          {p.name}{" "}
                          <span className="font-mono text-muted-foreground text-[11px]">({p.sku_prefix})</span>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            placeholder="Tarif Potong"
                            value={tariffDraft[p.id]?.cutting_rate ?? ""}
                            onChange={(e) =>
                              setTariffDraft((prev) => ({
                                ...prev,
                                [p.id]: {
                                  cutting_rate: e.target.value,
                                  sewing_rate: prev[p.id]?.sewing_rate ?? "",
                                },
                              }))
                            }
                            className="w-36 h-8 rounded-lg border border-border bg-background px-2 text-right"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            placeholder="Tarif Jahit"
                            value={tariffDraft[p.id]?.sewing_rate ?? ""}
                            onChange={(e) =>
                              setTariffDraft((prev) => ({
                                ...prev,
                                [p.id]: {
                                  cutting_rate: prev[p.id]?.cutting_rate ?? "",
                                  sewing_rate: e.target.value,
                                },
                              }))
                            }
                            className="w-36 h-8 rounded-lg border border-border bg-background px-2 text-right"
                          />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowTariffModal(false)}>
                Tutup
              </Button>
              <Button type="submit" disabled={savingTariff}>
                {savingTariff ? "Menyimpan..." : "Simpan Tarif"}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* SKU Detail Popover for Aggregated Receiving */}
      {skuDetailPo && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[1px]">
          <Card className="w-full max-w-2xl">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">
                Detail Penerimaan per SKU — {skuDetailPo.po_number} ({skuDetailPo.good_received_qty}/{skuDetailPo.target_qty} pcs)
              </CardTitle>
              <Button size="sm" variant="ghost" onClick={() => setSkuDetailPo(null)}>
                Tutup
              </Button>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 border-b border-border">
                  <tr>
                    <th className="text-left px-4 py-2">Produk</th>
                    <th className="text-left px-4 py-2">SKU</th>
                    <th className="text-right px-3 py-2">Rencana</th>
                    <th className="text-right px-3 py-2">Dikirim CMT</th>
                    <th className="text-right px-3 py-2">Diterima</th>
                    <th className="text-right px-3 py-2">Kurang</th>
                    <th className="text-right px-3 py-2">Rusak</th>
                    <th className="text-left px-4 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {skuDetailPo.production_order_items.map((it) => {
                    const rem = Math.max(
                      0,
                      it.target_qty - it.good_received_qty - (it.defect_qty ?? 0) - (it.shortage_qty ?? 0)
                    );
                    const done = rem === 0;
                    return (
                      <tr key={it.id}>
                        <td className="px-4 py-2">{it.product_name} ({it.color}/{it.size})</td>
                        <td className="px-4 py-2 font-mono">{it.sku}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{it.target_qty}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{it.cmt_dispatched_qty ?? 0}</td>
                        <td className="px-3 py-2 text-right font-bold text-emerald-600 tabular-nums">
                          {it.good_received_qty}/{it.target_qty}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{it.shortage_qty ?? 0}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{it.defect_qty ?? 0}</td>
                        <td className="px-4 py-2">
                          <Badge variant={done ? "default" : "secondary"}>
                            {done ? "Selesai" : `Sisa ${rem}`}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Unified PO Workflow Drawer/Modal */}
      {activePo && (
        <ProductionOrderWorkflowModal
          order={activePo.po}
          initialTab={activePo.tab}
          vendors={vendors}
          fabrics={fabrics}
          onClose={() => setActivePo(null)}
          onRefresh={load}
        />
      )}

      <ConfirmActionDialog
        open={confirmCreatePo}
        onCancel={() => setConfirmCreatePo(false)}
        onConfirm={executeCreatePo}
        loading={savingPo}
        title="Simpan Production Order Baru?"
        description={`Buat Production Order dengan ${form.items.filter((i) => i.variant_id && Number(i.target_qty) > 0).length} baris SKU dan estimasi biaya ${formatIDR(estimatedOrderCost.total)}?`}
        confirmLabel="Ya, Buat PO"
      />

      <ConfirmActionDialog
        open={confirmSaveTariff}
        onCancel={() => setConfirmSaveTariff(false)}
        onConfirm={executeSaveTariffs}
        loading={savingTariff}
        title="Simpan Perubahan Tarif Produksi?"
        description={`Perbarui tarif potong & jahit untuk ${tariffProducts.length} produk?`}
        confirmLabel="Ya, Simpan Tarif"
      />
    </div>
  );
}
