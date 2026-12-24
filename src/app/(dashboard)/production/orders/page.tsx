"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Plus, Search, Settings2, Trash2, X } from "lucide-react";
import { PageHeader } from "@/components/kit/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionDialog, DateInputDDMMYY } from "@/components/kit/confirm-dialog";
import { formatDate } from "@/lib/core/format";
import { MotionModal } from "@/components/motion/MotionPrimitives";
import { computePoMetricsFromChildren } from "@/lib/production/sync";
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
  fabric_type?: string;
  color: string;
  unit: string;
  fabric_balances?: {
    available_qty: number;
    reserved_qty: number;
  } | Array<{ available_qty: number; reserved_qty: number }> | null;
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

type CanonicalStatusCode =
  | "DRAFT"
  | "STOCK_WAIT"
  | "READY_FOR_CUTTING"
  | "CUTTING_IN_PROGRESS"
  | "CUTTING_COMPLETED"
  | "SEWING_IN_PROGRESS"
  | "PARTIALLY_RECEIVED"
  | "COMPLETED"
  | "CANCELLED";

function getFabricAvailable(f?: FabricOpt | null): number {
  if (!f) return 0;
  if (typeof f.available_qty === "number") return f.available_qty;
  const bal = Array.isArray(f.fabric_balances) ? f.fabric_balances[0] : f.fabric_balances;
  return Number(bal?.available_qty ?? 0);
}

function getPoDenominators(o: PoRow) {
  const m = computePoMetricsFromChildren(
    o.production_order_items ?? [],
    o.sewing_allocations ?? [],
    o
  );
  return {
    rollTotal: m.rollTotal,
    cutTotal: m.cutTotal,
    cmtTotal: m.allocatedTotal,
    unallocatedTotal: m.unallocatedTotal,
    targetTotal: m.targetTotal,
    denom: m.denom,
    good: m.goodTotal,
    defect: m.defectTotal,
    shortage: m.shortageTotal,
    receivedTotal: m.receivedTotal,
    inProductionTotal: m.inProductionTotal,
    remaining: m.remaining,
    pct: m.pct,
    allAllocDone: m.allAllocDone,
  };
}

function getPoFabricSummary(o: PoRow): string {
  const seen = new Map<string, string>();
  for (const it of o.production_order_items ?? []) {
    const f = it.fabric_items;
    if (f?.name) {
      const k = `${f.name}::${f.color}`;
      if (!seen.has(k)) seen.set(k, `${f.name} (${f.color})`);
    }
  }
  if (seen.size === 0 && o.fabric_items) {
    return `${o.fabric_items.name} (${o.fabric_items.color})`;
  }
  const vals = Array.from(seen.values());
  if (vals.length === 0) return "-";
  if (vals.length === 1) return vals[0];
  // Group colors under same fabric name if possible
  const byName = new Map<string, string[]>();
  for (const it of o.production_order_items ?? []) {
    const f = it.fabric_items;
    if (!f?.name) continue;
    const list = byName.get(f.name) ?? [];
    if (!list.includes(f.color)) list.push(f.color);
    byName.set(f.name, list);
  }
  if (byName.size === 1) {
    const [name, colors] = Array.from(byName.entries())[0];
    return `${name} (${colors.join(", ")})`;
  }
  return vals.join(" · ");
}

function getCanonicalPoStatus(o: PoRow): {
  code: CanonicalStatusCode;
  label: string;
  badgeClass: string;
} {
  if (o.status === "CANCELLED") {
    return {
      code: "CANCELLED",
      label: "Dibatalkan",
      badgeClass: "bg-rose-500/15 text-rose-700 border-rose-400/50 dark:text-rose-300",
    };
  }
  const d = getPoDenominators(o);
  const allocs = o.sewing_allocations ?? [];

  if (
    d.denom > 0 &&
    d.receivedTotal >= d.denom &&
    d.unallocatedTotal === 0 &&
    (allocs.length === 0 || d.allAllocDone)
  ) {
    return {
      code: "COMPLETED",
      label: "Completed",
      badgeClass: "bg-emerald-600 text-white border-emerald-600 font-semibold",
    };
  }
  if (d.receivedTotal > 0) {
    return {
      code: "PARTIALLY_RECEIVED",
      label: `Partially Received (${d.receivedTotal}/${d.denom})`,
      badgeClass: "bg-emerald-500/15 text-emerald-700 border-emerald-400/60 dark:text-emerald-300",
    };
  }
  if (d.cmtTotal > 0 || allocs.length > 0) {
    return {
      code: "SEWING_IN_PROGRESS",
      label: "Sewing in Progress",
      badgeClass: "bg-sky-500/15 text-sky-700 border-sky-400/50 dark:text-sky-300",
    };
  }
  if (d.cutTotal > 0 || o.status === "CUTTING_COMPLETED") {
    return {
      code: "CUTTING_COMPLETED",
      label: "Cutting Completed",
      badgeClass: "bg-indigo-500/15 text-indigo-700 border-indigo-400/50 dark:text-indigo-300",
    };
  }
  if (
    ["CUTTING_PENDING_VERIFY", "IN_CUTTING"].includes(o.status) ||
    Number(o.cutting_sent_fabric_qty ?? 0) > 0 ||
    Number(o.dispatched_fabric_qty ?? 0) > 0
  ) {
    return {
      code: "CUTTING_IN_PROGRESS",
      label: "Cutting in Progress",
      badgeClass: "bg-amber-400/20 text-amber-800 border-amber-400/60 dark:text-amber-300",
    };
  }
  if (["APPROVED", "MATERIAL_PREP", "READY_TO_SEND"].includes(o.status) || Number(o.allocated_fabric_qty ?? 0) > 0) {
    return {
      code: "READY_FOR_CUTTING",
      label: "Ready for Cutting",
      badgeClass: "bg-violet-500/15 text-violet-700 border-violet-400/50 dark:text-violet-300",
    };
  }
  if (Number(o.estimated_fabric_qty ?? 0) > 0 && Number(o.allocated_fabric_qty ?? 0) === 0) {
    return {
      code: "STOCK_WAIT",
      label: "Menunggu / Validasi Stok",
      badgeClass: "bg-orange-500/15 text-orange-700 border-orange-400/50 dark:text-orange-300",
    };
  }
  return {
    code: "DRAFT",
    label: "Draft",
    badgeClass: "bg-muted text-foreground border-border",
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
    notes: "",
    items: [{ fabric_key: "", fabric_id: "", estimated_fabric_qty: "1", variant_id: "" }],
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

  const fabricTypeGroups = useMemo(() => {
    const seen = new Map<string, string>();
    for (const f of fabrics) {
      if (!seen.has(f.name)) {
        seen.set(f.name, f.fabric_type ? `${f.name} (${f.fabric_type})` : f.name);
      }
    }
    return Array.from(seen.entries());
  }, [fabrics]);

  const rollRequirementsSummary = useMemo(() => {
    const map = new Map<
      string,
      { fabric_id: string; name: string; color: string; needed: number; available: number; insufficient: boolean }
    >();
    for (const row of form.items) {
      if (!row.fabric_id) continue;
      const rolls = Number(row.estimated_fabric_qty || 0);
      if (rolls <= 0) continue;
      const fab = fabrics.find((f) => f.id === row.fabric_id);
      if (!fab) continue;
      const avail = getFabricAvailable(fab);
      const prev = map.get(row.fabric_id);
      const nextNeeded = (prev?.needed ?? 0) + rolls;
      map.set(row.fabric_id, {
        fabric_id: row.fabric_id,
        name: fab.name,
        color: fab.color,
        needed: nextNeeded,
        available: avail,
        insufficient: nextNeeded > avail,
      });
    }
    return Array.from(map.values());
  }, [form.items, fabrics]);

  const hasInsufficientFabric = rollRequirementsSummary.some((s) => s.insufficient);

  function openAddModal() {
    setError(null);
    setMsg(null);
    setForm({
      order_date: new Date().toISOString().slice(0, 10),
      target_date: "",
      cutter_vendor_id: cutterVendors[0]?.id ?? "",
      notes: "",
      items: [{ fabric_key: "", fabric_id: "", estimated_fabric_qty: "", variant_id: "" }],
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

    if (!form.cutter_vendor_id) {
      setError("Pilih Vendor Cutting terlebih dahulu.");
      return;
    }
    const validItems = form.items.filter(
      (it) => it.variant_id && Number(it.estimated_fabric_qty) > 0 && it.fabric_id
    );
    if (validItems.length === 0) {
      setError("Setiap baris wajib memilih Jenis Kain, Warna, SKU/Size, dan Kebutuhan Roll (> 0).");
      return;
    }
    if (hasInsufficientFabric) {
      setError("Stok Inventory Fabric tidak mencukupi. Kurangi kebutuhan roll atau lakukan pembelian kain terlebih dahulu.");
      return;
    }
    setConfirmCreatePo(true);
  }

  async function executeCreatePo() {
    setConfirmCreatePo(false);
    setSavingPo(true);

    const validItems = form.items
      .filter((it) => it.variant_id && Number(it.estimated_fabric_qty) > 0 && it.fabric_id)
      .map((it) => ({
        variant_id: it.variant_id,
        target_qty: 0,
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
        cutter_vendor_id: form.cutter_vendor_id,
        vendor_id: null,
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
    setMsg(`Production Order baru ${json.order?.po_number} (${totalFab} roll) berhasil dibuat & stok kain di-reserve.`);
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
      const matchCutter = (o.cutter_vendor?.name ?? "").toLowerCase().includes(q);
      const matchVendor = (o.production_vendors?.name ?? "").toLowerCase().includes(q);
      const matchAllocVendor = (o.sewing_allocations ?? []).some((a) =>
        (a.vendor_name ?? a.production_vendors?.name ?? "").toLowerCase().includes(q)
      );
      const matchItem = o.production_order_items?.some(
        (it) =>
          it.sku.toLowerCase().includes(q) || it.product_name.toLowerCase().includes(q)
      );
      if (!matchPo && !matchCutter && !matchVendor && !matchAllocVendor && !matchItem) return false;
    }
    return true;
  });

  const activeOrders = useMemo(
    () =>
      filtered.filter((o) => {
        const code = getCanonicalPoStatus(o).code;
        return code !== "COMPLETED" && code !== "CANCELLED";
      }),
    [filtered]
  );

  const completedOrders = useMemo(
    () =>
      filtered.filter((o) => {
        const code = getCanonicalPoStatus(o).code;
        return code === "COMPLETED" || code === "CANCELLED";
      }),
    [filtered]
  );

  const totals = filtered.reduce(
    (acc, o) => {
      const d = getPoDenominators(o);
      acc.planned += d.denom;
      acc.cuttingDone += d.cutTotal;
      acc.sewing += d.inProductionTotal;
      acc.received += d.good;
      acc.pending += d.remaining;
      return acc;
    },
    { planned: 0, cuttingDone: 0, sewing: 0, received: 0, pending: 0 }
  );

  const stageOrders = useMemo(() => {
    if (!selectedStageCard) return [];
    return filtered.filter((o) => {
      const d = getPoDenominators(o);
      if (selectedStageCard === "planned") return d.denom > 0;
      if (selectedStageCard === "cuttingDone") return d.cutTotal > 0;
      if (selectedStageCard === "sewing") return d.inProductionTotal > 0;
      if (selectedStageCard === "received") return d.good > 0;
      return d.remaining > 0;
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
                  const d = getPoDenominators(o);
                  const qty =
                    selectedStageCard === "planned"
                      ? d.denom
                      : selectedStageCard === "cuttingDone"
                      ? d.cutTotal
                      : selectedStageCard === "sewing"
                      ? d.inProductionTotal
                      : selectedStageCard === "received"
                      ? d.good
                      : d.remaining;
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
          <option value="DRAFT">Draft</option>
          <option value="STOCK_WAIT">Menunggu / Validasi Stok</option>
          <option value="READY_FOR_CUTTING">Ready for Cutting</option>
          <option value="CUTTING_IN_PROGRESS">Cutting in Progress</option>
          <option value="CUTTING_COMPLETED">Cutting Completed</option>
          <option value="SEWING_IN_PROGRESS">Sewing in Progress</option>
          <option value="PARTIALLY_RECEIVED">Partially Received</option>
          <option value="COMPLETED">Completed</option>
        </select>
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-600">{error}</div>}
      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-700">{msg}</div>}

      {/* ACTIVE PRODUCTION ORDERS (Prioritized at top) & COMPLETED PRODUCTION ORDERS (At bottom) */}
      {[
        {
          key: "active",
          title: `ACTIVE PRODUCTION ORDERS (${activeOrders.length})`,
          list: activeOrders,
          empty: "Tidak ada Production Order yang sedang berjalan.",
        },
        {
          key: "completed",
          title: `COMPLETED PRODUCTION ORDERS (${completedOrders.length})`,
          list: completedOrders,
          empty: "Belum ada Production Order yang selesai.",
        },
      ].map((section) => (
        <Card key={section.key} className={section.key === "completed" ? "opacity-90" : undefined}>
          <CardHeader>
            <CardTitle className="text-base">{section.title}</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/50 border-b border-border text-muted-foreground whitespace-nowrap">
                <tr>
                  <th className="w-9 px-2 py-3" />
                  <th className="text-left px-3 py-3">PO &amp; Tanggal</th>
                  <th className="text-left px-3 py-3">Kain &amp; Roll</th>
                  <th className="text-left px-3 py-3">Vendor</th>
                  <th className="text-right px-3 py-3">Cutting</th>
                  <th className="text-left px-3 py-3 min-w-[175px]">Alokasi / Diterima</th>
                  <th className="text-left px-3 py-3">Status</th>
                  <th className="text-right px-4 py-3">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {section.list.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">
                      {section.empty}
                    </td>
                  </tr>
                ) : (
                  section.list.map((o) => {
                    const d = getPoDenominators(o);
                    const isExpanded = Boolean(expandedPoIds[o.id]);
                    const st = getCanonicalPoStatus(o);
                    const items = o.production_order_items ?? [];
                    const allocs = o.sewing_allocations ?? [];
                    const vendorAllocSummary = new Map<string, number>();
                    for (const al of allocs) {
                      const vName = al.vendor_name ?? al.production_vendors?.name ?? "Vendor";
                      vendorAllocSummary.set(
                        vName,
                        (vendorAllocSummary.get(vName) ?? 0) + Number(al.allocated_qty || 0)
                      );
                    }
                    const defaultTab: "cutting" | "cmt" | "receiving" =
                      d.cutTotal === 0
                        ? "cutting"
                        : d.unallocatedTotal > 0
                        ? "cmt"
                        : d.remaining > 0
                        ? "cmt"
                        : "receiving";
                    const actionLabel =
                      d.cutTotal === 0
                        ? "Cutting"
                        : d.unallocatedTotal > 0
                        ? "Bagi Vendor"
                        : st.code === "COMPLETED"
                        ? "Detail"
                        : "Kelola";
                    const fabricText = getPoFabricSummary(o);

                    return (
                      <Fragment key={o.id}>
                        <tr className="hover:bg-muted/20 transition-colors">
                          <td className="px-2 py-3 text-center align-top">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedPoIds((prev) => ({ ...prev, [o.id]: !prev[o.id] }))
                              }
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md hover:bg-muted text-muted-foreground"
                              title={isExpanded ? "Tutup rincian SKU" : "Lihat rincian SKU"}
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </td>
                          <td className="px-3 py-3 align-top whitespace-nowrap">
                            <div className="font-mono font-bold text-xs text-foreground">
                              {o.po_number}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-muted-foreground">
                              <span>{formatDate(o.order_date)}</span>
                              <span>·</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedPoIds((prev) => ({ ...prev, [o.id]: !prev[o.id] }))
                                }
                                className="font-medium text-primary hover:underline"
                              >
                                {items.length} SKU
                              </button>
                            </div>
                          </td>
                          <td className="px-3 py-3 align-top max-w-[240px]">
                            <div className="font-medium text-foreground truncate" title={fabricText}>
                              {fabricText}
                            </div>
                            <div className="text-[11px] text-muted-foreground tabular-nums mt-0.5">
                              {d.rollTotal} roll
                            </div>
                          </td>
                          <td className="px-3 py-3 align-top">
                            <div className="text-[11px] text-muted-foreground whitespace-nowrap">
                              Potong:{" "}
                              <span className="text-foreground font-medium">
                                {o.cutter_vendor?.name ?? "-"}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {vendorAllocSummary.size > 0 ? (
                                Array.from(vendorAllocSummary.entries()).map(([vName, qty]) => (
                                  <Badge
                                    key={vName}
                                    variant="outline"
                                    className="text-[10px] font-normal px-1.5 py-0"
                                  >
                                    {vName}: {qty}
                                  </Badge>
                                ))
                              ) : d.cutTotal > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => setActivePo({ po: o, tab: "cmt" })}
                                  className="inline-flex items-center rounded-md border border-dashed border-amber-500/70 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 transition-colors"
                                >
                                  + Pilih Vendor Jahit
                                </button>
                              ) : (
                                <span className="text-[11px] text-muted-foreground">
                                  Jahit: menunggu cutting
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3 align-top text-right whitespace-nowrap">
                            {d.cutTotal > 0 ? (
                              <span className="font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                                {d.cutTotal} pcs
                              </span>
                            ) : (
                              <span className="text-muted-foreground">Belum</span>
                            )}
                          </td>
                          <td className="px-3 py-3 align-top">
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] tabular-nums">
                                <span className="text-muted-foreground">
                                  Alokasi:{" "}
                                  <strong className="text-sky-600 dark:text-sky-400">
                                    {d.cmtTotal}/{d.cutTotal}
                                  </strong>
                                </span>
                                <span className="font-bold">{d.pct}%</span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    d.pct >= 100
                                      ? "bg-emerald-600"
                                      : d.good > 0
                                      ? "bg-emerald-500"
                                      : d.cmtTotal > 0
                                      ? "bg-sky-500"
                                      : "bg-amber-500"
                                  }`}
                                  style={{
                                    width: `${
                                      d.good > 0
                                        ? d.pct
                                        : d.cutTotal > 0 && d.cmtTotal > 0
                                        ? Math.min(100, Math.round((d.cmtTotal / d.cutTotal) * 100))
                                        : 0
                                    }%`,
                                  }}
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => setSkuDetailPo(o)}
                                className="flex items-center justify-between w-full text-[11px] tabular-nums hover:underline"
                                title="Klik untuk detail penerimaan per SKU"
                              >
                                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                  Diterima: {d.good}/{d.denom}
                                  {d.defect > 0 ? ` (${d.defect} def)` : ""}
                                </span>
                                <span className="text-rose-600 dark:text-rose-400 font-medium">
                                  Sisa {d.remaining}
                                </span>
                              </button>
                            </div>
                          </td>
                          <td className="px-3 py-3 align-top whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] whitespace-nowrap ${st.badgeClass}`}
                            >
                              {st.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                            <Button
                              size="sm"
                              variant={d.unallocatedTotal > 0 ? "default" : "outline"}
                              onClick={() => setActivePo({ po: o, tab: defaultTab })}
                            >
                              {actionLabel}
                            </Button>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-muted/20">
                            <td colSpan={8} className="px-6 py-3">
                              <div className="rounded-xl border border-border bg-background overflow-x-auto">
                                <table className="w-full text-[11px]">
                                  <thead className="bg-muted/40 border-b border-border text-muted-foreground whitespace-nowrap">
                                    <tr>
                                      <th className="text-left px-3 py-2">SKU</th>
                                      <th className="text-left px-3 py-2">Produk · Warna · Size</th>
                                      <th className="text-left px-3 py-2">Kain</th>
                                      <th className="text-right px-3 py-2">Roll</th>
                                      <th className="text-right px-3 py-2">Cutting</th>
                                      <th className="text-left px-3 py-2">Vendor Jahit</th>
                                      <th className="text-right px-3 py-2">Good</th>
                                      <th className="text-right px-3 py-2">Defect</th>
                                      <th className="text-right px-3 py-2">Sisa</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-border/50">
                                    {items.map((it) => {
                                      const itemAllocs = allocs.filter(
                                        (a) => a.production_order_item_id === it.id
                                      );
                                      const itemAllocSum =
                                        itemAllocs.length > 0
                                          ? itemAllocs.reduce((s, a) => s + Number(a.allocated_qty || 0), 0)
                                          : Number(it.cmt_dispatched_qty ?? 0);
                                      const itemDenom = Math.max(
                                        itemAllocSum,
                                        Number(it.cut_completed_qty ?? 0),
                                        Number(it.target_qty ?? 0)
                                      );
                                      const itemRcv =
                                        Number(it.good_received_qty) +
                                        Number(it.defect_qty ?? 0) +
                                        Number(it.shortage_qty ?? 0);
                                      const itemRem = Math.max(0, itemDenom - itemRcv);
                                      const itFab = it.fabric_items ?? o.fabric_items;
                                      return (
                                        <tr key={it.id} className="whitespace-nowrap">
                                          <td className="px-3 py-2 font-mono font-medium">{it.sku}</td>
                                          <td className="px-3 py-2">
                                            {it.product_name} ({it.color}/{it.size})
                                          </td>
                                          <td className="px-3 py-2 text-muted-foreground">
                                            {itFab ? `${itFab.name} (${itFab.color})` : "-"}
                                          </td>
                                          <td className="px-3 py-2 text-right tabular-nums">
                                            {it.estimated_fabric_qty ?? 0} roll
                                          </td>
                                          <td className="px-3 py-2 text-right tabular-nums text-amber-600 dark:text-amber-400 font-semibold">
                                            {it.cut_completed_qty ?? 0} pcs
                                          </td>
                                          <td className="px-3 py-2">
                                            {itemAllocs.length > 0 ? (
                                              <div className="flex flex-wrap gap-1">
                                                {itemAllocs.map((a) => (
                                                  <Badge
                                                    key={a.id}
                                                    variant="outline"
                                                    className="text-[10px] font-normal px-1.5 py-0"
                                                  >
                                                    {a.vendor_name ?? a.production_vendors?.name ?? "Vendor"}:{" "}
                                                    {a.allocated_qty}
                                                  </Badge>
                                                ))}
                                              </div>
                                            ) : (
                                              <span className="text-muted-foreground">
                                                {itemAllocSum > 0 ? `${itemAllocSum} pcs` : "Belum dibagi"}
                                              </span>
                                            )}
                                          </td>
                                          <td className="px-3 py-2 text-right tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                                            {it.good_received_qty} pcs
                                          </td>
                                          <td className="px-3 py-2 text-right tabular-nums text-rose-600">
                                            {it.defect_qty ?? 0} pcs
                                          </td>
                                          <td className="px-3 py-2 text-right tabular-nums font-semibold">
                                            {itemRem} pcs
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                  <tfoot className="bg-muted/40 border-t border-border font-bold whitespace-nowrap">
                                    <tr>
                                      <td colSpan={3} className="px-3 py-2">
                                        TOTAL ({items.length} SKU)
                                      </td>
                                      <td className="px-3 py-2 text-right tabular-nums">
                                        {d.rollTotal} roll
                                      </td>
                                      <td className="px-3 py-2 text-right tabular-nums text-amber-600 dark:text-amber-400">
                                        {d.cutTotal} pcs
                                      </td>
                                      <td className="px-3 py-2 text-sky-600 dark:text-sky-400 tabular-nums">
                                        {d.cmtTotal}/{d.cutTotal} pcs
                                      </td>
                                      <td className="px-3 py-2 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                                        {d.good} pcs
                                      </td>
                                      <td className="px-3 py-2 text-right tabular-nums text-rose-600">
                                        {d.defect} pcs
                                      </td>
                                      <td className="px-3 py-2 text-right tabular-nums">
                                        {d.remaining} pcs
                                      </td>
                                    </tr>
                                  </tfoot>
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
      ))}

      {/* Add Production Order Modal */}
      <MotionModal open={showAdd} onClose={() => setShowAdd(false)} maxWidthClass="max-w-3xl">
        <div className="max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex flex-row items-center justify-between border-b border-border pb-3">
              <h3 className="text-base font-heading font-semibold">Add Production Order</h3>
              <Button size="sm" variant="ghost" onClick={() => setShowAdd(false)}>
                Tutup
              </Button>
            </div>
            <div>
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

                {/* Step 1: Vendor Cutting (Vendor Penjahitan dipilih setelah hasil cutting selesai) */}
                <div>
                  <label className="text-xs text-muted-foreground">Vendor Cutting *</label>
                  <select
                    required
                    value={form.cutter_vendor_id}
                    onChange={(e) => setForm({ ...form, cutter_vendor_id: e.target.value })}
                    className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs mt-1"
                  >
                    <option value="">Pilih Vendor Cutting *</option>
                    {cutterVendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.work_type})
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Vendor penjahitan belum dipilih di tahap ini. Pembagian ke vendor jahit dilakukan setelah hasil cutting aktual dicatat.
                  </p>
                </div>

                {/* Step 2: Pemilihan Jenis Kain, Warna, Size/SKU & Kebutuhan Roll (auto-copy Jenis Kain & Warna) */}
                <div className="space-y-2 border border-border rounded-xl p-3 bg-muted/15">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">
                      Material Kain (Roll) &amp; Size / SKU ({form.items.length} baris)
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const last = form.items[form.items.length - 1];
                        setForm({
                          ...form,
                          items: [
                            ...form.items,
                            {
                              fabric_key: last?.fabric_key ?? "",
                              fabric_id: last?.fabric_id ?? "",
                              estimated_fabric_qty: "",
                              variant_id: "",
                            },
                          ],
                        });
                      }}
                    >
                      + Tambah Baris
                    </Button>
                  </div>

                  {form.items.map((item, idx) => {
                    const colorOptions = fabrics.filter((f) => f.name === item.fabric_key);
                    const chosenFabric = fabrics.find((f) => f.id === item.fabric_id);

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
                          value={item.fabric_key}
                          onChange={(e) => {
                            const fk = e.target.value;
                            setForm({
                              ...form,
                              items: form.items.map((row, i) =>
                                i === idx ? { ...row, fabric_key: fk, fabric_id: "" } : row
                              ),
                            });
                          }}
                          className="col-span-3 h-9 rounded-lg border border-border bg-background px-2 text-xs"
                        >
                          <option value="">Jenis Kain *</option>
                          {fabricTypeGroups.map(([name, label]) => (
                            <option key={name} value={name}>
                              {label}
                            </option>
                          ))}
                        </select>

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
                          className="col-span-3 h-9 rounded-lg border border-border bg-background px-2 text-xs"
                        >
                          <option value="">Warna *</option>
                          {colorOptions.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.color} (Stok: {getFabricAvailable(f)} roll)
                            </option>
                          ))}
                        </select>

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
                          <option value="">Size / SKU *</option>
                          {sortedVariants.map((v) => {
                            const pName = Array.isArray(v.products) ? v.products[0]?.name : v.products?.name;
                            const isMatch = chosenFabric && colorMatches(v.color, chosenFabric.color);
                            return (
                              <option key={v.id} value={v.id}>
                                {isMatch ? "★ " : ""}{v.size} · {v.sku} — {pName ?? ""} ({v.color})
                              </option>
                            );
                          })}
                        </select>

                        <div className="col-span-2 flex items-center gap-1">
                          <input
                            type="number"
                            step="1"
                            min="1"
                            required
                            placeholder="Roll *"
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
                            className="w-full h-9 rounded-lg border border-border bg-background px-2 text-xs tabular-nums"
                          />
                          <span className="text-[10px] font-semibold text-muted-foreground uppercase">roll</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            if (form.items.length > 1) {
                              setForm({ ...form, items: form.items.filter((_, i) => i !== idx) });
                            } else {
                              setForm({
                                ...form,
                                items: [{ fabric_key: "", fabric_id: "", estimated_fabric_qty: "", variant_id: "" }],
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

                {/* Total Kebutuhan Roll per Jenis & Warna + Validasi Inventory Fabric */}
                {rollRequirementsSummary.length > 0 && (
                  <div
                    className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                      hasInsufficientFabric
                        ? "border-rose-500/50 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                        : "border-emerald-500/40 bg-emerald-500/5"
                    }`}
                  >
                    <p className="font-semibold">
                      Ringkasan Kebutuhan Roll &amp; Validasi Stok Inventory Fabric:
                    </p>
                    {rollRequirementsSummary.map((s) => (
                      <div key={s.fabric_id} className="flex items-center justify-between tabular-nums">
                        <span>
                          {s.name} ({s.color})
                        </span>
                        <span
                          className={
                            s.insufficient
                              ? "font-bold text-rose-600 dark:text-rose-400"
                              : "font-bold text-foreground"
                          }
                        >
                          {s.needed}/{s.available}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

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
                  <Button type="submit" disabled={hasInsufficientFabric}>
                    Simpan Production Order
                  </Button>
                </div>
              </form>
            </div>
        </div>
      </MotionModal>

      {/* Modal Tarif Potong & Jahit per Produk */}
      <MotionModal
        open={showTariffModal}
        onClose={() => setShowTariffModal(false)}
        maxWidthClass="max-w-2xl"
      >
          <form
            onSubmit={requestSaveTariffs}
            className="w-full p-5 space-y-4 max-h-[85vh] flex flex-col"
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
      </MotionModal>

      {/* SKU Detail Popover for Aggregated Receiving (Spec §6.1) */}
      <MotionModal
        open={Boolean(skuDetailPo)}
        onClose={() => setSkuDetailPo(null)}
        maxWidthClass="max-w-2xl"
      >
      {skuDetailPo && (() => {
        const pd = getPoDenominators(skuDetailPo);
        return (
          <div className="w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="flex flex-row items-center justify-between px-5 py-4 border-b border-border">
              <h3 className="text-base font-heading font-semibold">
                Detail Penerimaan per SKU — {skuDetailPo.po_number} ({pd.receivedTotal}/{pd.denom} pcs · {pd.pct}%)
              </h3>
              <Button size="sm" variant="ghost" onClick={() => setSkuDetailPo(null)}>
                Tutup
              </Button>
            </div>
            <div className="overflow-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 border-b border-border whitespace-nowrap">
                    <tr>
                      <th className="text-left px-4 py-2">Produk &amp; SKU</th>
                      <th className="text-right px-3 py-2">Alokasi</th>
                      <th className="text-right px-3 py-2">Good</th>
                      <th className="text-right px-3 py-2">Defect</th>
                      <th className="text-right px-3 py-2">Total Diterima</th>
                      <th className="text-right px-3 py-2">Sisa</th>
                      <th className="text-left px-4 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {skuDetailPo.production_order_items.map((it) => {
                      const denom = Math.max(
                        Number(it.cmt_dispatched_qty ?? 0),
                        Number(it.cut_completed_qty ?? 0),
                        Number(it.target_qty ?? 0)
                      );
                      const good = Number(it.good_received_qty ?? 0);
                      const defect = Number(it.defect_qty ?? 0);
                      const shortage = Number(it.shortage_qty ?? 0);
                      const totalRcv = good + defect + shortage;
                      const rem = Math.max(0, denom - totalRcv);
                      const done = denom > 0 && rem === 0;
                      return (
                        <tr key={it.id} className="whitespace-nowrap">
                          <td className="px-4 py-2">
                            <span className="font-mono font-semibold">{it.sku}</span>
                            <span className="block text-[11px] text-muted-foreground">
                              {it.product_name} ({it.color}/{it.size})
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{denom}</td>
                          <td className="px-3 py-2 text-right font-semibold text-emerald-600 tabular-nums">{good}</td>
                          <td className="px-3 py-2 text-right text-rose-600 tabular-nums">{defect}</td>
                          <td className="px-3 py-2 text-right font-bold tabular-nums">{totalRcv}</td>
                          <td className="px-3 py-2 text-right text-amber-600 font-semibold tabular-nums">{rem}</td>
                          <td className="px-4 py-2">
                            <Badge variant={done ? "default" : "secondary"}>
                              {done ? "Completed" : totalRcv > 0 ? `Partial` : "Menunggu"}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-muted/40 border-t border-border font-bold whitespace-nowrap">
                    <tr>
                      <td className="px-4 py-2">TOTAL ({skuDetailPo.production_order_items.length} SKU)</td>
                      <td className="px-3 py-2 text-right tabular-nums">{pd.denom}</td>
                      <td className="px-3 py-2 text-right text-emerald-600 tabular-nums">{pd.good}</td>
                      <td className="px-3 py-2 text-right text-rose-600 tabular-nums">{pd.defect}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{pd.receivedTotal}</td>
                      <td className="px-3 py-2 text-right text-amber-600 tabular-nums">{pd.remaining}</td>
                      <td className="px-4 py-2 tabular-nums">{pd.pct}%</td>
                    </tr>
                  </tfoot>
                </table>
            </div>
          </div>
        );
      })()}
      </MotionModal>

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
        description={`Buat Production Order dengan ${form.items.filter((i) => i.variant_id && Number(i.estimated_fabric_qty) > 0).length} baris kombinasi & total ${rollRequirementsSummary.reduce((s, r) => s + r.needed, 0)} roll kain (otomatis di-reserve)?`}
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
