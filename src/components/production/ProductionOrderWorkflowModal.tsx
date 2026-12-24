"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  Lock,
  PackageCheck,
  Plus,
  Scissors,
  Shirt,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionDialog, DateInputDDMMYY } from "@/components/kit/confirm-dialog";
import { MotionModal } from "@/components/motion/MotionPrimitives";
import {
  SuratJalanPreviewModal,
  type SuratJalanDoc,
} from "@/components/production/SuratJalanPreviewModal";
import { formatDate, formatDateTime } from "@/lib/core/format";
import { computePoMetricsFromChildren } from "@/lib/production/sync";

export interface PoItem {
  id: string;
  variant_id: string;
  fabric_id?: string | null;
  fabric_items?: { id?: string; fabric_code?: string; name: string; color: string; unit: string } | null;
  estimated_fabric_qty?: number | null;
  sku: string;
  product_name: string;
  color: string;
  size: string;
  target_qty: number;
  cut_completed_qty?: number;
  cmt_dispatched_qty?: number;
  completed_sewing_qty?: number;
  good_received_qty: number;
  defect_qty?: number;
  shortage_qty?: number;
}

export interface SewingAllocationRow {
  id: string;
  production_order_id: string;
  production_order_item_id: string;
  vendor_id: string;
  vendor_name?: string;
  production_vendors?: { id?: string; name: string } | null;
  allocated_qty: number;
  good_received_qty: number;
  defect_qty: number;
  shortage_qty: number;
  notes?: string | null;
}

export interface PoRow {
  id: string;
  po_number: string;
  order_date: string;
  target_date: string | null;
  status: string;
  vendor_id: string | null;
  cutter_vendor_id?: string | null;
  fabric_id: string;
  target_qty: number;
  estimated_fabric_qty: number;
  allocated_fabric_qty: number;
  dispatched_fabric_qty: number;
  cutting_sent_fabric_qty?: number;
  cutting_in_progress_qty?: number;
  cut_completed_qty?: number;
  cutting_damaged_fabric_qty?: number;
  cutting_missing_fabric_qty?: number;
  cutting_leftover_fabric_qty?: number;
  cmt_dispatched_qty?: number;
  in_production_qty: number;
  completed_sewing_qty: number;
  good_received_qty: number;
  defect_qty?: number;
  shortage_qty?: number;
  notes?: string | null;
  production_vendors: { id?: string; name: string; sewing_rate?: number } | null;
  cutter_vendor?: { id?: string; name: string } | null;
  fabric_items: { id?: string; name: string; color: string; unit: string } | null;
  production_order_items: PoItem[];
  sewing_allocations?: SewingAllocationRow[];
  production_order_events?: Array<{
    id: string;
    event_type: string;
    event_label: string;
    quantity: number;
    notes: string | null;
    created_at: string;
    profiles?: { full_name: string } | null;
  }>;
}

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

interface DispatchRow {
  id: string;
  dispatch_no: string;
  dispatch_date: string;
  stage?: string;
  fabric_id?: string | null;
  qty_sent: number;
  pcs_qty?: number;
  unit: string;
  verification_status?: string;
  production_vendors?: { name: string } | null;
  fabric_items?: { fabric_code?: string; name: string; color: string; unit: string } | null;
  delivery_orders?: { id: string; sj_number: string; status: string } | null;
}

interface CutVerificationRow {
  id: string;
  fabric_sent_qty: number;
  cut_pcs_qty: number;
  discrepancy_reason: string | null;
  is_finalized: boolean;
  verified_at: string;
  verifier?: { full_name: string } | null;
}

interface ReceivingRow {
  id: string;
  receiving_no: string;
  receiving_date: string;
  pic_receiver: string | null;
  inspection_notes: string | null;
}

interface VendorDraftBlock {
  key: string;
  vendor_id: string;
  qtyByItem: Record<string, string>;
}

interface Props {
  order: PoRow;
  initialTab?: "cutting" | "cmt" | "receiving" | "surat-jalan";
  vendors: VendorOpt[];
  fabrics: FabricOpt[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
}

type ConfirmRequest =
  | { kind: "cut_sj" }
  | { kind: "verify_dispatch"; dispatchId: string; dispatchNo: string }
  | { kind: "save_cutting"; finalize: boolean }
  | { kind: "save_allocations"; issueSj: boolean };

function buildInitialVendorDrafts(
  items: PoItem[],
  allocs: SewingAllocationRow[]
): VendorDraftBlock[] {
  if (allocs.length === 0) {
    return [
      {
        key: "vd-init-0",
        vendor_id: "",
        qtyByItem: Object.fromEntries(items.map((it) => [it.id, ""])),
      },
    ];
  }
  const byVendor = new Map<string, Record<string, string>>();
  for (const a of allocs) {
    const map = byVendor.get(a.vendor_id) ?? Object.fromEntries(items.map((it) => [it.id, ""]));
    map[a.production_order_item_id] = a.allocated_qty > 0 ? String(a.allocated_qty) : "";
    byVendor.set(a.vendor_id, map);
  }
  return Array.from(byVendor.entries()).map(([vendor_id, qtyByItem], idx) => ({
    key: `vd-${vendor_id}-${idx}`,
    vendor_id,
    qtyByItem,
  }));
}

export function ProductionOrderWorkflowModal({
  order,
  initialTab = "cutting",
  vendors,
  fabrics,
  onClose,
  onRefresh,
}: Props) {
  const [tab, setTab] = useState<"cutting" | "cmt" | "receiving" | "surat-jalan">(initialTab);
  const [dispatches, setDispatches] = useState<DispatchRow[]>([]);
  const [cutVerifs, setCutVerifs] = useState<CutVerificationRow[]>([]);
  const [deliveryOrders, setDeliveryOrders] = useState<SuratJalanDoc[]>([]);
  const [receivings, setReceivings] = useState<ReceivingRow[]>([]);
  const [sewingAllocations, setSewingAllocations] = useState<SewingAllocationRow[]>(
    order.sewing_allocations ?? []
  );
  const [previewSj, setPreviewSj] = useState<SuratJalanDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [showCutSjPanel, setShowCutSjPanel] = useState(false);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);
  const [allocInitialized, setAllocInitialized] = useState(false);
  const [allocDispatchDate, setAllocDispatchDate] = useState(new Date().toISOString().slice(0, 10));
  const [allocNotes, setAllocNotes] = useState("");

  const cutterVendors = useMemo(() => {
    const cutters = vendors.filter((v) => v.vendor_category === "cutter");
    return cutters.length > 0 ? cutters : vendors;
  }, [vendors]);

  // All non-fabric vendors can be chosen for sewing (prioritize 'production' category at top)
  const sewingVendors = useMemo(() => {
    const sorted = [...vendors].filter((v) => v.vendor_category !== "fabric");
    sorted.sort((a, b) => {
      const pa = (a.vendor_category ?? "production") === "production" ? 0 : 1;
      const pb = (b.vendor_category ?? "production") === "production" ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return a.name.localeCompare(b.name);
    });
    return sorted.length > 0 ? sorted : vendors;
  }, [vendors]);

  const items = order.production_order_items ?? [];

  // Derive authoritative live metrics straight from SKUs & sewing allocations
  const metrics = useMemo(
    () => computePoMetricsFromChildren(items, sewingAllocations, order),
    [items, sewingAllocations, order]
  );

  // Build unique fabrics attached to this PO (from items first, then header fallback)
  const poFabrics = useMemo(() => {
    const map = new Map<
      string,
      { fabric_id: string; fabric_name: string; color: string; unit: string; sent_qty: number }
    >();
    for (const it of items) {
      const fid = it.fabric_id || order.fabric_id;
      if (!fid) continue;
      const ref = fabrics.find((f) => f.id === fid);
      const prev = map.get(fid);
      map.set(fid, {
        fabric_id: fid,
        fabric_name: it.fabric_items?.name ?? ref?.name ?? order.fabric_items?.name ?? "Kain",
        color: it.fabric_items?.color ?? ref?.color ?? order.fabric_items?.color ?? "-",
        unit: it.fabric_items?.unit ?? ref?.unit ?? order.fabric_items?.unit ?? "roll",
        sent_qty: (prev?.sent_qty ?? 0) + Number(it.estimated_fabric_qty ?? 0),
      });
    }
    if (map.size === 0 && order.fabric_id) {
      const ref = fabrics.find((f) => f.id === order.fabric_id);
      map.set(order.fabric_id, {
        fabric_id: order.fabric_id,
        fabric_name: order.fabric_items?.name ?? ref?.name ?? "Kain",
        color: order.fabric_items?.color ?? ref?.color ?? "-",
        unit: order.fabric_items?.unit ?? ref?.unit ?? "roll",
        sent_qty: metrics.rollTotal,
      });
    }
    return Array.from(map.values());
  }, [items, fabrics, order, metrics.rollTotal]);

  const fabricLabel = useMemo(() => {
    if (poFabrics.length === 0) return "-";
    if (poFabrics.length === 1) return `${poFabrics[0].fabric_name} (${poFabrics[0].color})`;
    const first = poFabrics[0];
    return `${first.fabric_name} · ${poFabrics.map((f) => f.color).join(", ")}`;
  }, [poFabrics]);

  // Cutting Surat Jalan form
  const [cutDispForm, setCutDispForm] = useState({
    cutter_vendor_id: order.cutter_vendor_id ?? cutterVendors[0]?.id ?? "",
    fabric_id: order.fabric_id,
    qty_sent: metrics.rollTotal > 0 ? String(metrics.rollTotal) : "",
    dispatch_date: new Date().toISOString().slice(0, 10),
    driver_name: "",
    vehicle_no: "",
    notes: "",
  });

  // Cutting SKU verification form (starts blank if 0, prefilled if already cut)
  const [cutResult, setCutResult] = useState({
    discrepancy_reason: "",
    discrepancy_confirmed: false,
    skuCutQty: Object.fromEntries(
      items.map((it) => [
        it.id,
        it.cut_completed_qty && Number(it.cut_completed_qty) > 0 ? String(it.cut_completed_qty) : "",
      ])
    ) as Record<string, string>,
  });

  // Free Multi-Vendor Sewing Allocation draft blocks
  const [vendorDrafts, setVendorDrafts] = useState<VendorDraftBlock[]>(() =>
    buildInitialVendorDrafts(items, order.sewing_allocations ?? [])
  );
  const vendorSelectRefs = useRef<Array<HTMLSelectElement | null>>([]);
  const pendingVendorFocusIdx = useRef<number | null>(null);

  useEffect(() => {
    if (pendingVendorFocusIdx.current !== null) {
      const target = vendorSelectRefs.current[pendingVendorFocusIdx.current];
      pendingVendorFocusIdx.current = null;
      if (target) target.focus();
    }
  }, [vendorDrafts.length]);

  async function loadStages(syncDrafts = false) {
    const res = await fetch(`/api/production/stages?production_order_id=${order.id}`);
    const json = await res.json();
    if (res.ok) {
      setDispatches(json.dispatches ?? []);
      setCutVerifs(json.cuttingVerifications ?? []);
      setDeliveryOrders(json.deliveryOrders ?? []);
      setReceivings(json.receivings ?? []);
      const freshAllocs: SewingAllocationRow[] = Array.isArray(json.sewingAllocations)
        ? json.sewingAllocations
        : [];
      setSewingAllocations(freshAllocs);
      if (syncDrafts || !allocInitialized) {
        setVendorDrafts(buildInitialVendorDrafts(items, freshAllocs));
        setAllocInitialized(true);
      }
    }
  }

  useEffect(() => {
    loadStages(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);

  // Received floor per (itemId::vendorId) so users can never shrink/delete already-received qty
  const receivedFloorMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of sewingAllocations) {
      const rcv =
        Number(a.good_received_qty ?? 0) +
        Number(a.defect_qty ?? 0) +
        Number(a.shortage_qty ?? 0);
      m.set(`${a.production_order_item_id}::${a.vendor_id}`, rcv);
    }
    return m;
  }, [sewingAllocations]);

  const receivedTotalByVendor = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of sewingAllocations) {
      const rcv =
        Number(a.good_received_qty ?? 0) +
        Number(a.defect_qty ?? 0) +
        Number(a.shortage_qty ?? 0);
      m.set(a.vendor_id, (m.get(a.vendor_id) ?? 0) + rcv);
    }
    return m;
  }, [sewingAllocations]);

  // Duplicate vendor selection detection
  const vendorCountInDraft = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of vendorDrafts) {
      if (!d.vendor_id) continue;
      m.set(d.vendor_id, (m.get(d.vendor_id) ?? 0) + 1);
    }
    return m;
  }, [vendorDrafts]);

  const hasDuplicateVendors = Array.from(vendorCountInDraft.values()).some((c) => c > 1);

  // Live allocation rollup per SKU across ALL vendor draft cards
  const allocSummaryByItem = useMemo(() => {
    const map: Record<
      string,
      { cutQty: number; allocatedDraft: number; remaining: number; isOver: boolean; belowReceived: boolean; minFloor: number }
    > = {};
    for (const it of items) {
      const cutQty = Number(it.cut_completed_qty ?? 0);
      let allocatedDraft = 0;
      let belowReceived = false;
      let minFloor = 0;
      for (const a of sewingAllocations) {
        if (a.production_order_item_id === it.id) {
          minFloor +=
            Number(a.good_received_qty ?? 0) +
            Number(a.defect_qty ?? 0) +
            Number(a.shortage_qty ?? 0);
        }
      }
      for (const vd of vendorDrafts) {
        if (!vd.vendor_id) continue;
        const q = Math.max(0, Number(vd.qtyByItem[it.id] || 0));
        allocatedDraft += q;
        const floor = receivedFloorMap.get(`${it.id}::${vd.vendor_id}`) ?? 0;
        if (q < floor) belowReceived = true;
      }
      // Also check if a previously received vendor was removed entirely
      for (const a of sewingAllocations) {
        if (a.production_order_item_id !== it.id) continue;
        const rcv =
          Number(a.good_received_qty ?? 0) +
          Number(a.defect_qty ?? 0) +
          Number(a.shortage_qty ?? 0);
        if (rcv > 0 && !vendorDrafts.some((vd) => vd.vendor_id === a.vendor_id)) {
          belowReceived = true;
        }
      }
      const remaining = cutQty - allocatedDraft;
      map[it.id] = {
        cutQty,
        allocatedDraft,
        remaining,
        isOver: remaining < 0,
        belowReceived,
        minFloor,
      };
    }
    return map;
  }, [items, vendorDrafts, sewingAllocations, receivedFloorMap]);

  const totalDraftAllocated = Object.values(allocSummaryByItem).reduce(
    (s, r) => s + r.allocatedDraft,
    0
  );
  const totalDraftRemaining = metrics.cutTotal - totalDraftAllocated;
  const hasAnyOverAlloc = Object.values(allocSummaryByItem).some((r) => r.isOver);
  const hasAnyBelowReceived = Object.values(allocSummaryByItem).some((r) => r.belowReceived);

  // Stage completion states (derived strictly from actual child data!)
  const isCuttingLocked =
    cutVerifs.some((v) => v.is_finalized) ||
    [
      "CUTTING_COMPLETED",
      "CMT_PENDING_VERIFY",
      "IN_PRODUCTION",
      "PARTIALLY_COMPLETED",
      "COMPLETED",
      "PARTIALLY_RECEIVED",
      "RECEIVED_BY_WAREHOUSE",
    ].includes(order.status);

  const isSewingFullyComplete =
    metrics.cutTotal > 0 &&
    metrics.unallocatedTotal === 0 &&
    metrics.remaining === 0 &&
    metrics.allAllocDone;

  const isReceivingComplete =
    metrics.denom > 0 && metrics.remaining === 0 && metrics.receivedTotal > 0;

  const allSjVerified =
    deliveryOrders.length > 0 &&
    deliveryOrders.every((d) => (d.verification_status ?? "PENDING_VERIFICATION") === "VERIFIED");

  const cuttingSjs = useMemo(
    () => deliveryOrders.filter((d) => d.stage === "CUTTING" || d.sj_type === "FABRIC_TO_CUTTER"),
    [deliveryOrders]
  );
  const cmtSjs = useMemo(
    () => deliveryOrders.filter((d) => d.stage === "CMT" || d.sj_type === "CUT_GOODS_TO_CMT"),
    [deliveryOrders]
  );

  const uniqueSewingVendorNames = useMemo(() => {
    const names = new Set<string>();
    for (const al of sewingAllocations) {
      const n = al.production_vendors?.name ?? al.vendor_name;
      if (n) names.add(n);
    }
    return Array.from(names);
  }, [sewingAllocations]);

  function handleFillRemainingForVendor(blockKey: string) {
    setVendorDrafts((prev) => {
      return prev.map((blk) => {
        if (blk.key !== blockKey) return blk;
        const nextQtyByItem: Record<string, string> = { ...blk.qtyByItem };
        for (const it of items) {
          const cutQty = Number(it.cut_completed_qty ?? 0);
          const otherAllocated = prev.reduce((sum, other) => {
            if (other.key === blockKey || !other.vendor_id) return sum;
            return sum + Math.max(0, Number(other.qtyByItem[it.id] || 0));
          }, 0);
          const fillQty = Math.max(0, cutQty - otherAllocated);
          nextQtyByItem[it.id] = fillQty > 0 ? String(fillQty) : "";
        }
        return { ...blk, qtyByItem: nextQtyByItem };
      });
    });
  }

  function handleAddVendorBlock() {
    pendingVendorFocusIdx.current = vendorDrafts.length;
    setVendorDrafts((prev) => [
      ...prev,
      {
        key: `vd-${Date.now()}-${prev.length}`,
        vendor_id: "",
        qtyByItem: Object.fromEntries(items.map((it) => [it.id, ""])),
      },
    ]);
  }

  function handleRemoveVendorBlock(blockKey: string) {
    setVendorDrafts((prev) => {
      if (prev.length <= 1) {
        return [
          {
            key: `vd-empty-${Date.now()}`,
            vendor_id: "",
            qtyByItem: Object.fromEntries(items.map((it) => [it.id, ""])),
          },
        ];
      }
      return prev.filter((b) => b.key !== blockKey);
    });
  }

  async function executeConfirmedAction() {
    if (!confirmReq) return;
    const req = confirmReq;
    setConfirmReq(null);
    setBusy(true);
    setError(null);
    setMsg(null);

    if (req.kind === "cut_sj") {
      const res = await fetch("/api/production/stages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cutting_dispatch",
          production_order_id: order.id,
          cutter_vendor_id: cutDispForm.cutter_vendor_id,
          fabric_id: cutDispForm.fabric_id,
          qty_sent: Number(cutDispForm.qty_sent),
          dispatch_date: cutDispForm.dispatch_date,
          driver_name: cutDispForm.driver_name || null,
          vehicle_no: cutDispForm.vehicle_no || null,
          notes: cutDispForm.notes || null,
          idempotency_key: `cut-dsp-${order.id}-${Date.now()}`,
        }),
      });
      const json = await res.json();
      setBusy(false);
      if (!res.ok) {
        setError(json.error ?? "Gagal membuat Surat Jalan pemotong");
        return;
      }
      setMsg(`Surat Jalan Pemotong ${json.suratJalan?.sj_number ?? ""} berhasil diterbitkan.`);
      setShowCutSjPanel(false);
      await Promise.all([loadStages(), onRefresh()]);
      return;
    }

    if (req.kind === "verify_dispatch") {
      const res = await fetch("/api/production/stages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify_dispatch",
          dispatch_id: req.dispatchId,
        }),
      });
      const json = await res.json();
      setBusy(false);
      if (!res.ok) {
        setError(json.error ?? "Gagal memverifikasi pengiriman");
        return;
      }
      setMsg(`Pengiriman & Surat Jalan (${req.dispatchNo}) terverifikasi.`);
      await Promise.all([loadStages(), onRefresh()]);
      return;
    }

    if (req.kind === "save_cutting") {
      const skuResults = items.map((it) => ({
        production_order_item_id: it.id,
        cut_completed_qty: Math.max(0, Number(cutResult.skuCutQty[it.id] || 0)),
      }));
      const totalCutInput = skuResults.reduce((s, r) => s + r.cut_completed_qty, 0);
      if (req.finalize && totalCutInput <= 0) {
        setBusy(false);
        setError("Isi minimal 1 hasil cutting aktual (> 0 pcs) sebelum menyelesaikan pemotongan.");
        return;
      }

      const fabric_results = poFabrics.map((f) => ({
        fabric_id: f.fabric_id,
        fabric_name: f.fabric_name,
        color: f.color,
        unit: f.unit,
        sent_qty: Number(f.sent_qty || 0),
        used_qty: Number(f.sent_qty || 0),
        damaged_qty: 0,
        missing_qty: 0,
        leftover_qty: 0,
      }));

      const res = await fetch("/api/production/stages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify_cutting_result",
          production_order_id: order.id,
          fabric_sent_qty: fabric_results.reduce((s, r) => s + r.sent_qty, 0),
          fabric_used_qty: fabric_results.reduce((s, r) => s + r.used_qty, 0),
          damaged_fabric_qty: 0,
          missing_fabric_qty: 0,
          leftover_fabric_qty: 0,
          fabric_results,
          discrepancy_reason: cutResult.discrepancy_reason || null,
          discrepancy_confirmed: true,
          is_finalized: req.finalize,
          sku_results: skuResults,
        }),
      });
      const json = await res.json();
      setBusy(false);
      if (!res.ok) {
        setError(json.error ?? "Gagal menyimpan verifikasi pemotongan");
        return;
      }
      setMsg(
        req.finalize
          ? `Pemotongan selesai (${totalCutInput} pcs) & terkunci. Lanjut ke tab 2. Penjahitan & Vendor untuk membagi vendor jahit.`
          : `Hasil potong sementara (${totalCutInput} pcs) berhasil disimpan.`
      );
      await Promise.all([loadStages(), onRefresh()]);
      return;
    }

    if (req.kind === "save_allocations") {
      const payloadAllocs: Array<{
        production_order_item_id: string;
        vendor_id: string;
        allocated_qty: number;
      }> = [];
      for (const vd of vendorDrafts) {
        if (!vd.vendor_id) continue;
        for (const it of items) {
          const q = Math.max(0, Number(vd.qtyByItem[it.id] || 0));
          if (q > 0) {
            payloadAllocs.push({
              production_order_item_id: it.id,
              vendor_id: vd.vendor_id,
              allocated_qty: q,
            });
          }
        }
      }

      const res = await fetch("/api/production/stages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_sewing_allocations",
          production_order_id: order.id,
          issue_surat_jalan: req.issueSj,
          dispatch_date: allocDispatchDate,
          notes: allocNotes || null,
          allocations: payloadAllocs,
        }),
      });
      const json = await res.json();
      setBusy(false);
      if (!res.ok) {
        setError(json.error ?? "Gagal menyimpan alokasi vendor penjahitan");
        return;
      }
      const sjs: Array<{ sj_number: string }> = json.createdSuratJalans ?? [];
      setMsg(
        `Alokasi vendor berhasil disimpan (${json.metrics?.allocatedTotal ?? totalDraftAllocated}/${metrics.cutTotal} pcs)${
          sjs.length > 0 ? ` · Surat Jalan: ${sjs.map((s) => s.sj_number).join(", ")}` : ""
        }. Otomatis tersedia di Warehouse > Stock In.`
      );
      await Promise.all([loadStages(true), onRefresh()]);
    }
  }

  const confirmDialogMeta = useMemo(() => {
    if (!confirmReq) return { title: "", desc: "", label: "Ya, Lanjutkan" };
    if (confirmReq.kind === "cut_sj") {
      return {
        title: "Terbitkan Surat Jalan Pemotong?",
        desc: `Buat dokumen Surat Jalan pengiriman ${cutDispForm.qty_sent} roll kain ke vendor pemotong?`,
        label: "Ya, Buat Surat Jalan",
      };
    }
    if (confirmReq.kind === "verify_dispatch") {
      return {
        title: `Verifikasi Penerimaan ${confirmReq.dispatchNo}?`,
        desc: "Pengiriman dan Surat Jalan akan ditandai TERVERIFIKASI.",
        label: "Ya, Verifikasi",
      };
    }
    if (confirmReq.kind === "save_cutting") {
      return {
        title: confirmReq.finalize ? "Selesaikan & Kunci Pemotongan?" : "Simpan Hasil Cutting?",
        desc: confirmReq.finalize
          ? "Setelah dikunci, hasil cutting menjadi acuan pembagian bebas ke vendor penjahitan di tab berikutnya."
          : "Simpan update hasil potong per SKU saat ini.",
        label: confirmReq.finalize ? "Ya, Selesaikan & Kunci" : "Ya, Simpan Update",
      };
    }
    return {
      title: confirmReq.issueSj
        ? "Simpan Alokasi & Terbitkan Surat Jalan?"
        : "Simpan Alokasi Vendor Penjahitan?",
      desc: confirmReq.issueSj
        ? `Tetapkan pembagian ${totalDraftAllocated}/${metrics.cutTotal} pcs ke vendor jahit dan terbitkan Surat Jalan untuk tambahan alokasi baru.`
        : `Tetapkan pembagian ${totalDraftAllocated}/${metrics.cutTotal} pcs ke vendor jahit. Data langsung tersedia di Warehouse > Stock In.`,
      label: confirmReq.issueSj ? "Ya, Simpan & Terbitkan SJ" : "Ya, Simpan Alokasi",
    };
  }, [confirmReq, cutDispForm.qty_sent, totalDraftAllocated, metrics.cutTotal]);

  const tabDefs = [
    { id: "cutting" as const, label: "1. Pemotongan", icon: Scissors, done: isCuttingLocked },
    {
      id: "cmt" as const,
      label: `2. Penjahitan & Vendor (${metrics.allocatedTotal}/${metrics.cutTotal})`,
      icon: Shirt,
      done: isSewingFullyComplete,
    },
    {
      id: "receiving" as const,
      label: `3. Penerimaan (${metrics.goodTotal}/${metrics.denom})`,
      icon: PackageCheck,
      done: isReceivingComplete,
    },
    {
      id: "surat-jalan" as const,
      label: `4. Surat Jalan (${deliveryOrders.length})`,
      icon: FileText,
      done: allSjVerified,
    },
  ];

  const totalCutInput = items.reduce(
    (s, it) => s + Math.max(0, Number(cutResult.skuCutQty[it.id] || 0)),
    0
  );

  return (
    <MotionModal open onClose={onClose} maxWidthClass="max-w-5xl">
      <div className="flex flex-col max-h-[92vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-border bg-muted/30">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold font-mono">{order.po_number}</h2>
              <Badge variant="outline">{order.status}</Badge>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                <span>
                  Roll: <strong className="text-foreground">{metrics.rollTotal}</strong>
                </span>
                <span>·</span>
                <span>
                  Cutting: <strong className="text-amber-600 dark:text-amber-400">{metrics.cutTotal} pcs</strong>
                </span>
                <span>·</span>
                <span>
                  Dialokasi: <strong className="text-sky-600 dark:text-sky-400">{metrics.allocatedTotal}/{metrics.cutTotal} pcs</strong>
                </span>
                <span>·</span>
                <span>
                  Warehouse: <strong className="text-emerald-600 dark:text-emerald-400">{metrics.goodTotal}/{metrics.denom} pcs</strong>
                </span>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Tgl: {formatDate(order.order_date)} · Kain: <strong className="text-foreground">{fabricLabel}</strong> · Pemotong:{" "}
              <strong className="text-foreground">{order.cutter_vendor?.name ?? "-"}</strong> · Jahit:{" "}
              <strong className="text-foreground">
                {uniqueSewingVendorNames.length > 0 ? uniqueSewingVendorNames.join(", ") : "Belum dipilih"}
              </strong>
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Step Tabs */}
        <div className="flex flex-wrap gap-1.5 px-5 py-2.5 border-b border-border bg-background text-xs">
          {tabDefs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setError(null);
                  setMsg(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium border transition-colors ${
                  t.done
                    ? active
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/50 hover:bg-emerald-500/25"
                    : active
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-muted/50 text-muted-foreground border-transparent hover:text-foreground"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
                {t.done && <CheckCircle2 className="h-3.5 w-3.5" />}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
          {error && (
            <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-xs text-destructive">
              {error}
            </div>
          )}
          {msg && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300">
              {msg}
            </div>
          )}

          {/* TAB 1: PEMOTONGAN */}
          {tab === "cutting" && (
            <div className="space-y-4">
              {/* Surat Jalan Pemotong Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-border bg-muted/20">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold">Surat Jalan Pemotong:</span>
                  {cuttingSjs.length === 0 ? (
                    <span className="text-muted-foreground">Belum ada Surat Jalan pemotong.</span>
                  ) : (
                    cuttingSjs.map((sj) => (
                      <button
                        key={sj.id}
                        type="button"
                        onClick={() => setPreviewSj(sj)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border font-mono text-[11px] transition-colors ${
                          sj.verification_status === "VERIFIED"
                            ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                            : "bg-background border-border hover:bg-muted"
                        }`}
                      >
                        <FileText className="h-3 w-3" />
                        {sj.sj_number}
                      </button>
                    ))
                  )}
                </div>
                {!isCuttingLocked && (
                  <Button
                    type="button"
                    size="sm"
                    variant={showCutSjPanel ? "default" : "outline"}
                    onClick={() => setShowCutSjPanel((v) => !v)}
                  >
                    <FileText className="h-3.5 w-3.5 mr-1.5" />
                    {showCutSjPanel ? "Tutup Form SJ" : "Surat Jalan Pemotong"}
                  </Button>
                )}
              </div>

              {showCutSjPanel && !isCuttingLocked && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setConfirmReq({ kind: "cut_sj" });
                  }}
                  className="rounded-xl border border-primary/30 bg-primary/5 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs"
                >
                  <div className="sm:col-span-3 font-semibold text-sm">
                    Buat Surat Jalan Pengiriman Kain ke Pemotong
                  </div>
                  <div>
                    <label className="block text-muted-foreground mb-1">Vendor Pemotong</label>
                    <select
                      required
                      value={cutDispForm.cutter_vendor_id}
                      onChange={(e) => setCutDispForm({ ...cutDispForm, cutter_vendor_id: e.target.value })}
                      className="w-full h-9 rounded-lg border border-input bg-background px-2"
                    >
                      <option value="">Pilih Pemotong...</option>
                      {cutterVendors.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.work_type})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-muted-foreground mb-1">Kain</label>
                    <select
                      required
                      value={cutDispForm.fabric_id}
                      onChange={(e) => setCutDispForm({ ...cutDispForm, fabric_id: e.target.value })}
                      className="w-full h-9 rounded-lg border border-input bg-background px-2"
                    >
                      {fabrics.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name} ({f.color}) — Sisa: {f.available_qty ?? 0} {f.unit}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-muted-foreground mb-1">Kuantitas Kain (roll)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.1"
                      required
                      placeholder="Isi jumlah roll"
                      value={cutDispForm.qty_sent}
                      onChange={(e) => setCutDispForm({ ...cutDispForm, qty_sent: e.target.value })}
                      className="w-full h-9 rounded-lg border border-input bg-background px-3 tabular-nums"
                    />
                  </div>
                  <DateInputDDMMYY
                    required
                    value={cutDispForm.dispatch_date}
                    onChange={(v) => setCutDispForm({ ...cutDispForm, dispatch_date: v })}
                  />
                  <input
                    placeholder="Supir / Kurir"
                    value={cutDispForm.driver_name}
                    onChange={(e) => setCutDispForm({ ...cutDispForm, driver_name: e.target.value })}
                    className="h-9 rounded-lg border border-input bg-background px-3"
                  />
                  <input
                    placeholder="No. Kendaraan / Catatan"
                    value={cutDispForm.vehicle_no}
                    onChange={(e) => setCutDispForm({ ...cutDispForm, vehicle_no: e.target.value })}
                    className="h-9 rounded-lg border border-input bg-background px-3"
                  />
                  <div className="sm:col-span-3 flex justify-end">
                    <Button type="submit" size="sm" disabled={busy}>
                      Terbitkan Surat Jalan Pemotong
                    </Button>
                  </div>
                </form>
              )}

              {isCuttingLocked ? (
                <div className="space-y-4 rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-emerald-700 dark:text-emerald-300">
                    <div className="flex items-center gap-2 font-semibold text-sm">
                      <Lock className="h-4 w-4" />
                      Pemotongan Selesai &amp; Terkunci
                    </div>
                    <Badge className="bg-emerald-600 text-white tabular-nums">
                      Total: {metrics.cutTotal} pcs
                    </Badge>
                  </div>

                  <div className="border border-emerald-500/30 rounded-xl overflow-x-auto bg-background">
                    <table className="w-full text-xs">
                      <thead className="bg-emerald-500/10 border-b border-emerald-500/20 whitespace-nowrap">
                        <tr>
                          <th className="text-left px-3 py-2">SKU</th>
                          <th className="text-left px-3 py-2">Produk · Warna · Size</th>
                          <th className="text-left px-3 py-2">Kain</th>
                          <th className="text-right px-3 py-2">Roll</th>
                          <th className="text-right px-3 py-2">Hasil Cutting</th>
                          <th className="text-right px-3 py-2">Sudah Dialokasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {items.map((it) => {
                          const fab =
                            it.fabric_items ??
                            fabrics.find((f) => f.id === (it.fabric_id || order.fabric_id));
                          const itemAlloc = sewingAllocations
                            .filter((a) => a.production_order_item_id === it.id)
                            .reduce((s, a) => s + Number(a.allocated_qty ?? 0), 0);
                          return (
                            <tr key={it.id} className="whitespace-nowrap">
                              <td className="px-3 py-2 font-mono">{it.sku}</td>
                              <td className="px-3 py-2">
                                {it.product_name} ({it.color}/{it.size})
                              </td>
                              <td className="px-3 py-2 text-muted-foreground">
                                {fab ? `${fab.name} (${fab.color})` : "-"}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {it.estimated_fabric_qty ?? 0} roll
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums font-bold text-emerald-600 dark:text-emerald-400">
                                {it.cut_completed_qty ?? 0} pcs
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {itemAlloc}/{it.cut_completed_qty ?? 0} pcs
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
                          <td className="px-3 py-2 text-right tabular-nums">{metrics.rollTotal} roll</td>
                          <td className="px-3 py-2 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                            {metrics.cutTotal} pcs
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {metrics.allocatedTotal}/{metrics.cutTotal} pcs
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  <div className="flex justify-end">
                    <Button type="button" size="sm" onClick={() => setTab("cmt")}>
                      Lanjut: Pilih &amp; Bagi Vendor Jahit
                      <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  {dispatches.filter((d) => (d.stage ?? "CUTTING") === "CUTTING").length > 0 && (
                    <div className="space-y-2 rounded-xl border border-border p-3 bg-muted/15">
                      <p className="text-xs font-semibold text-muted-foreground">
                        Status Pengiriman Kain ke Pemotong:
                      </p>
                      {dispatches
                        .filter((d) => (d.stage ?? "CUTTING") === "CUTTING")
                        .map((d) => (
                          <div
                            key={d.id}
                            className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-background border border-border text-xs"
                          >
                            <div className="whitespace-nowrap">
                              <span className="font-mono font-semibold">{d.dispatch_no}</span> ·{" "}
                              <span>{d.production_vendors?.name ?? "-"}</span> ·{" "}
                              <strong>
                                {d.qty_sent} {d.unit}
                              </strong>{" "}
                              · {formatDate(d.dispatch_date)}
                            </div>
                            <div className="flex items-center gap-2">
                              <Badge
                                variant={d.verification_status === "VERIFIED" ? "default" : "secondary"}
                                className={
                                  d.verification_status === "VERIFIED"
                                    ? "bg-emerald-600 text-white"
                                    : "bg-amber-400/20 text-amber-800 dark:text-amber-300"
                                }
                              >
                                {d.verification_status ?? "VERIFIED"}
                              </Badge>
                              {d.verification_status === "PENDING_VERIFICATION" && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={busy}
                                  onClick={() =>
                                    setConfirmReq({
                                      kind: "verify_dispatch",
                                      dispatchId: d.id,
                                      dispatchNo: d.dispatch_no,
                                    })
                                  }
                                >
                                  Verifikasi
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                    </div>
                  )}

                  <div className="rounded-xl border border-border p-4 space-y-4">
                    <h3 className="font-semibold text-sm flex items-center gap-2">
                      <Scissors className="h-4 w-4 text-emerald-600" />
                      Verifikasi Barang Selesai Dipotong per SKU
                    </h3>
                    <div className="border border-border rounded-xl overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-muted/50 border-b border-border whitespace-nowrap">
                          <tr>
                            <th className="text-left px-3 py-2">SKU</th>
                            <th className="text-left px-3 py-2">Produk · Warna · Size</th>
                            <th className="text-left px-3 py-2">Kain</th>
                            <th className="text-right px-3 py-2">Roll</th>
                            <th className="text-right px-3 py-2">Hasil Cutting Aktual (pcs)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {items.map((it) => {
                            const fab =
                              it.fabric_items ??
                              fabrics.find((f) => f.id === (it.fabric_id || order.fabric_id));
                            return (
                              <tr key={it.id} className="whitespace-nowrap">
                                <td className="px-3 py-2 font-mono">{it.sku}</td>
                                <td className="px-3 py-2">
                                  {it.product_name} ({it.color}/{it.size})
                                </td>
                                <td className="px-3 py-2 text-muted-foreground">
                                  {fab ? `${fab.name} (${fab.color})` : "-"}
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums">
                                  {it.estimated_fabric_qty ?? 0} roll
                                </td>
                                <td className="px-3 py-2 text-right">
                                  <input
                                    type="number"
                                    min="0"
                                    placeholder="Isi pcs"
                                    value={cutResult.skuCutQty[it.id] ?? ""}
                                    onChange={(e) =>
                                      setCutResult({
                                        ...cutResult,
                                        skuCutQty: { ...cutResult.skuCutQty, [it.id]: e.target.value },
                                      })
                                    }
                                    className="w-24 h-8 rounded-md border border-input bg-background px-2 text-right tabular-nums"
                                  />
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
                            <td className="px-3 py-2 text-right tabular-nums">{metrics.rollTotal} roll</td>
                            <td className="px-3 py-2 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                              {totalCutInput} pcs
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    <div className="text-xs space-y-1">
                      <label className="block text-muted-foreground">
                        Catatan Hasil Pemotongan (opsional)
                      </label>
                      <input
                        placeholder="Catatan hasil pemotongan..."
                        value={cutResult.discrepancy_reason}
                        onChange={(e) =>
                          setCutResult({ ...cutResult, discrepancy_reason: e.target.value })
                        }
                        className="w-full h-9 rounded-lg border border-input bg-background px-3"
                      />
                    </div>

                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => setConfirmReq({ kind: "save_cutting", finalize: false })}
                      >
                        Simpan Update Parsial
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy || totalCutInput <= 0}
                        onClick={() => setConfirmReq({ kind: "save_cutting", finalize: true })}
                      >
                        Selesaikan &amp; Kunci Pemotongan
                      </Button>
                    </div>

                    {cutVerifs.length > 0 && (
                      <div className="pt-3 border-t border-border/60 space-y-1.5 text-xs">
                        <p className="font-semibold text-muted-foreground">Riwayat Update Pemotongan:</p>
                        {cutVerifs.map((v) => (
                          <div
                            key={v.id}
                            className="p-2 rounded-lg bg-muted/30 flex flex-wrap justify-between gap-2"
                          >
                            <span>
                              Selesai: <strong>{v.cut_pcs_qty} pcs</strong>
                              {v.discrepancy_reason ? ` (${v.discrepancy_reason})` : ""}
                            </span>
                            <span className="text-muted-foreground whitespace-nowrap">
                              {v.verifier?.full_name ?? "User"} · {formatDateTime(v.verified_at)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: PENJAHITAN & PEMILIHAN / PEMBAGIAN BEBAS MULTI-VENDOR */}
          {tab === "cmt" && (
            <div className="space-y-4">
              {/* Issued Surat Jalan CMT quick bar */}
              {cmtSjs.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl border border-border bg-muted/20 text-xs">
                  <span className="font-semibold">Surat Jalan CMT Terbit:</span>
                  {cmtSjs.map((sj) => (
                    <button
                      key={sj.id}
                      type="button"
                      onClick={() => setPreviewSj(sj)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border font-mono text-[11px] transition-colors ${
                        sj.verification_status === "VERIFIED"
                          ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                          : "bg-background border-border hover:bg-muted"
                      }`}
                    >
                      <FileText className="h-3 w-3" />
                      {sj.sj_number}
                    </button>
                  ))}
                </div>
              )}

              {metrics.cutTotal <= 0 ? (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-6 text-center space-y-2">
                  <p className="font-semibold text-sm text-amber-800 dark:text-amber-300">
                    Hasil Cutting Belum Dicatat
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Catat hasil cutting aktual (pcs) terlebih dahulu di tab{" "}
                    <strong>1. Pemotongan</strong> sebelum memilih dan membagi vendor penjahitan.
                  </p>
                  <Button type="button" size="sm" variant="outline" onClick={() => setTab("cutting")}>
                    Buka Tab Pemotongan
                  </Button>
                </div>
              ) : (
                <>
                  {/* Live SKU Allocation Rollup Summary */}
                  <div className="rounded-xl border border-border bg-muted/15 p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm flex items-center gap-2">
                          <Shirt className="h-4 w-4 text-primary" />
                          Ringkasan Alokasi per SKU (Sinkron Total PO)
                        </p>
                        <p className="text-muted-foreground mt-0.5">
                          Bagi hasil cutting sesuka hati ke satu atau beberapa vendor jahit. Tidak ada batas persentase — total per SKU tidak boleh melebihi hasil cutting aktual.
                        </p>
                      </div>
                      <Badge
                        variant="outline"
                        className={`text-xs font-bold tabular-nums px-3 py-1 ${
                          hasAnyOverAlloc
                            ? "border-rose-500 text-rose-600 dark:text-rose-400 bg-rose-500/10"
                            : totalDraftRemaining === 0
                            ? "border-emerald-500 text-emerald-700 dark:text-emerald-300 bg-emerald-500/10"
                            : "border-amber-500 text-amber-700 dark:text-amber-300 bg-amber-500/10"
                        }`}
                      >
                        Sisa: {totalDraftRemaining}/{metrics.cutTotal} pcs
                      </Badge>
                    </div>

                    <div className="border border-border rounded-xl overflow-x-auto bg-background">
                      <table className="w-full text-xs">
                        <thead className="bg-muted/50 border-b border-border whitespace-nowrap">
                          <tr>
                            <th className="text-left px-3 py-2">SKU</th>
                            <th className="text-left px-3 py-2">Produk · Kain · Warna · Size</th>
                            <th className="text-right px-3 py-2">Cutting</th>
                            <th className="text-right px-3 py-2">Dialokasikan</th>
                            <th className="text-right px-3 py-2">Sisa/Total</th>
                            <th className="text-left px-3 py-2">Distribusi Vendor</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/50">
                          {items.map((it) => {
                            const sum = allocSummaryByItem[it.id];
                            const fab =
                              it.fabric_items ??
                              fabrics.find((f) => f.id === (it.fabric_id || order.fabric_id));
                            const activeVendorsForSku = vendorDrafts
                              .filter((vd) => vd.vendor_id && Number(vd.qtyByItem[it.id] || 0) > 0)
                              .map((vd) => {
                                const vn =
                                  sewingVendors.find((v) => v.id === vd.vendor_id)?.name ?? "Vendor";
                                return `${vn}: ${Number(vd.qtyByItem[it.id] || 0)}`;
                              });
                            return (
                              <tr key={it.id} className="whitespace-nowrap">
                                <td className="px-3 py-2 font-mono font-medium">{it.sku}</td>
                                <td className="px-3 py-2 text-muted-foreground">
                                  <span className="text-foreground font-medium">{it.product_name}</span> ·{" "}
                                  {fab?.name ?? "-"} · {it.color} · {it.size}
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums font-medium">
                                  {sum?.cutQty ?? 0} pcs
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums text-sky-600 dark:text-sky-400 font-semibold">
                                  {sum?.allocatedDraft ?? 0} pcs
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums">
                                  <span
                                    className={
                                      sum?.isOver
                                        ? "font-bold text-rose-600 dark:text-rose-400"
                                        : sum?.remaining === 0
                                        ? "font-bold text-emerald-600 dark:text-emerald-400"
                                        : "font-bold text-foreground"
                                    }
                                  >
                                    {sum?.remaining ?? 0}/{sum?.cutQty ?? 0}
                                  </span>
                                </td>
                                <td className="px-3 py-2">
                                  {activeVendorsForSku.length === 0 ? (
                                    <span className="text-muted-foreground">Belum dibagi</span>
                                  ) : (
                                    <div className="flex flex-wrap gap-1">
                                      {activeVendorsForSku.map((lbl) => (
                                        <Badge key={lbl} variant="outline" className="text-[10px] font-normal">
                                          {lbl}
                                        </Badge>
                                      ))}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot className="bg-muted/40 border-t border-border font-bold whitespace-nowrap">
                          <tr>
                            <td colSpan={2} className="px-3 py-2">
                              TOTAL ({items.length} SKU)
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">{metrics.cutTotal} pcs</td>
                            <td className="px-3 py-2 text-right tabular-nums text-sky-600 dark:text-sky-400">
                              {totalDraftAllocated} pcs
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              <span
                                className={
                                  hasAnyOverAlloc
                                    ? "text-rose-600 dark:text-rose-400"
                                    : totalDraftRemaining === 0
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-foreground"
                                }
                              >
                                {totalDraftRemaining}/{metrics.cutTotal}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-muted-foreground font-normal">
                              {vendorDrafts.filter((v) => v.vendor_id).length} vendor aktif
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>

                  {/* Flexible Multi-Vendor Allocation Cards */}
                  <div className="space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-sm">
                        Pembagian Vendor Penjahitan ({vendorDrafts.length} vendor)
                      </p>
                      <Button type="button" size="sm" variant="outline" onClick={handleAddVendorBlock}>
                        <Plus className="h-3.5 w-3.5 mr-1" />
                        Tambah Vendor Jahit
                      </Button>
                    </div>

                    {vendorDrafts.map((blk, bIdx) => {
                      const vendorRcvTotal = blk.vendor_id
                        ? (receivedTotalByVendor.get(blk.vendor_id) ?? 0)
                        : 0;
                      const blkTotal = items.reduce(
                        (s, it) => s + Math.max(0, Number(blk.qtyByItem[it.id] || 0)),
                        0
                      );
                      const isDup =
                        Boolean(blk.vendor_id) && (vendorCountInDraft.get(blk.vendor_id) ?? 0) > 1;
                      return (
                        <div
                          key={blk.key}
                          className={`rounded-xl border p-3.5 space-y-3 bg-card ${
                            isDup ? "border-rose-500/60" : "border-border"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                              <select
                                ref={(el) => {
                                  vendorSelectRefs.current[bIdx] = el;
                                }}
                                value={blk.vendor_id}
                                onChange={(e) => {
                                  const vid = e.target.value;
                                  setVendorDrafts((prev) =>
                                    prev.map((x) =>
                                      x.key === blk.key ? { ...x, vendor_id: vid } : x
                                    )
                                  );
                                }}
                                className="flex-1 max-w-sm h-9 rounded-lg border border-input bg-background px-2.5 text-xs"
                              >
                                <option value="">Pilih Vendor Penjahitan {bIdx + 1}...</option>
                                {sewingVendors.map((v) => (
                                  <option key={v.id} value={v.id}>
                                    {v.name} ({v.work_type})
                                  </option>
                                ))}
                              </select>
                              <Badge variant="secondary" className="tabular-nums">
                                Total: {blkTotal} pcs
                              </Badge>
                              {vendorRcvTotal > 0 && (
                                <Badge className="bg-emerald-600 text-white tabular-nums">
                                  Sudah Diterima: {vendorRcvTotal} pcs
                                </Badge>
                              )}
                              {isDup && (
                                <span className="text-[11px] font-semibold text-rose-600">
                                  Vendor duplikat — gabungkan ke satu kartu
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={!blk.vendor_id}
                                onClick={() => handleFillRemainingForVendor(blk.key)}
                                title="Isi otomatis sisa belum dialokasikan ke vendor ini"
                              >
                                <Sparkles className="h-3.5 w-3.5 mr-1" />
                                Isi Sisa
                              </Button>
                              <button
                                type="button"
                                disabled={vendorRcvTotal > 0}
                                onClick={() => handleRemoveVendorBlock(blk.key)}
                                title={
                                  vendorRcvTotal > 0
                                    ? "Tidak bisa dihapus karena sudah ada penerimaan di Warehouse"
                                    : "Hapus vendor dari alokasi"
                                }
                                className="h-9 w-9 rounded-lg border border-input bg-background text-muted-foreground hover:text-destructive disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center shrink-0"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>

                          <div className="border border-border rounded-lg overflow-x-auto bg-background">
                            <table className="w-full text-xs">
                              <thead className="bg-muted/40 border-b border-border whitespace-nowrap">
                                <tr>
                                  <th className="text-left px-3 py-1.5">SKU</th>
                                  <th className="text-left px-3 py-1.5">Kain / Warna / Ukuran</th>
                                  <th className="text-right px-3 py-1.5">Sisa/Cutting</th>
                                  {vendorRcvTotal > 0 && (
                                    <th className="text-right px-3 py-1.5">Min. Diterima</th>
                                  )}
                                  <th className="text-right px-3 py-1.5">Alokasi (pcs)</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border/50">
                                {items.map((it) => {
                                  const sum = allocSummaryByItem[it.id];
                                  const fab =
                                    it.fabric_items ??
                                    fabrics.find((f) => f.id === (it.fabric_id || order.fabric_id));
                                  const floor = blk.vendor_id
                                    ? (receivedFloorMap.get(`${it.id}::${blk.vendor_id}`) ?? 0)
                                    : 0;
                                  const currentVal = blk.qtyByItem[it.id] ?? "";
                                  const isUnderFloor =
                                    blk.vendor_id !== "" &&
                                    Number(currentVal || 0) < floor;
                                  return (
                                    <tr key={it.id} className="whitespace-nowrap">
                                      <td className="px-3 py-1.5 font-mono">{it.sku}</td>
                                      <td className="px-3 py-1.5 text-muted-foreground">
                                        {fab?.name ?? "-"} · {it.color} · {it.size}
                                      </td>
                                      <td className="px-3 py-1.5 text-right tabular-nums">
                                        <span
                                          className={
                                            sum?.isOver
                                              ? "font-bold text-rose-600 dark:text-rose-400"
                                              : "font-bold text-foreground"
                                          }
                                        >
                                          {sum?.remaining ?? 0}/{sum?.cutQty ?? 0}
                                        </span>
                                      </td>
                                      {vendorRcvTotal > 0 && (
                                        <td className="px-3 py-1.5 text-right tabular-nums text-emerald-600">
                                          {floor} pcs
                                        </td>
                                      )}
                                      <td className="px-3 py-1.5 text-right">
                                        <input
                                          type="number"
                                          min={floor}
                                          placeholder="Isi pcs"
                                          value={currentVal}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setVendorDrafts((prev) =>
                                              prev.map((x) =>
                                                x.key === blk.key
                                                  ? { ...x, qtyByItem: { ...x.qtyByItem, [it.id]: val } }
                                                  : x
                                              )
                                            );
                                          }}
                                          className={`w-24 h-8 rounded-md border px-2 text-right tabular-nums bg-background ${
                                            sum?.isOver || isUnderFloor
                                              ? "border-rose-500 text-rose-600"
                                              : "border-input"
                                          }`}
                                        />
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })}

                    {hasAnyOverAlloc && (
                      <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                        Total alokasi melebihi hasil cutting aktual pada salah satu SKU. Kurangi jumlah agar sisa tidak minus.
                      </p>
                    )}
                    {hasAnyBelowReceived && (
                      <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                        Alokasi tidak boleh dikurangi di bawah jumlah yang sudah diterima Warehouse.
                      </p>
                    )}

                    {/* Optional SJ date & notes + save buttons */}
                    <div className="rounded-xl border border-border bg-muted/20 p-3.5 flex flex-wrap items-end justify-between gap-3">
                      <div className="flex flex-wrap items-end gap-2.5 flex-1 min-w-[260px]">
                        <div>
                          <label className="block text-[11px] text-muted-foreground mb-1">
                            Tanggal Kirim / Alokasi
                          </label>
                          <DateInputDDMMYY
                            value={allocDispatchDate}
                            onChange={(v) => setAllocDispatchDate(v)}
                            className="w-36"
                          />
                        </div>
                        <div className="flex-1 min-w-[180px]">
                          <label className="block text-[11px] text-muted-foreground mb-1">
                            Catatan (opsional)
                          </label>
                          <input
                            placeholder="Catatan pembagian vendor jahit..."
                            value={allocNotes}
                            onChange={(e) => setAllocNotes(e.target.value)}
                            className="w-full h-9 rounded-lg border border-input bg-background px-3 text-xs"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={
                            busy ||
                            hasDuplicateVendors ||
                            hasAnyOverAlloc ||
                            hasAnyBelowReceived
                          }
                          onClick={() => setConfirmReq({ kind: "save_allocations", issueSj: false })}
                        >
                          Simpan Alokasi Vendor
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={
                            busy ||
                            hasDuplicateVendors ||
                            hasAnyOverAlloc ||
                            hasAnyBelowReceived ||
                            totalDraftAllocated <= 0
                          }
                          onClick={() => setConfirmReq({ kind: "save_allocations", issueSj: true })}
                        >
                          Simpan &amp; Terbitkan Surat Jalan
                        </Button>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 3: PENERIMAAN WAREHOUSE (READ-ONLY) */}
          {tab === "receiving" && (
            <div className="space-y-4">
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3.5 text-xs ${
                  isReceivingComplete
                    ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                    : "border-border bg-muted/20"
                }`}
              >
                <div>
                  <p className="font-semibold tabular-nums">
                    Penerimaan Warehouse (Read-Only):{" "}
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {metrics.receivedTotal}/{metrics.denom} pcs (Good: {metrics.goodTotal} · Defect:{" "}
                      {metrics.defectTotal})
                    </span>{" "}
                    · Sisa: <strong>{metrics.remaining} pcs</strong> ({metrics.pct}%)
                  </p>
                  <p className="text-muted-foreground mt-0.5">
                    Input penerimaan barang jadi dilakukan melalui menu{" "}
                    <strong>Warehouse &gt; Stock In</strong>.
                  </p>
                </div>
                {isReceivingComplete && (
                  <Badge className="bg-emerald-600 text-white">Semua Barang Masuk Gudang</Badge>
                )}
              </div>

              <div className="border border-border rounded-xl overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 border-b border-border whitespace-nowrap">
                    <tr>
                      <th className="text-left px-3 py-2">SKU</th>
                      <th className="text-left px-3 py-2">Produk &amp; Varian</th>
                      <th className="text-right px-3 py-2">Cutting</th>
                      <th className="text-right px-3 py-2">Alokasi</th>
                      <th className="text-right px-3 py-2">Good</th>
                      <th className="text-right px-3 py-2">Defect</th>
                      <th className="text-right px-3 py-2">Sisa</th>
                      <th className="text-left px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {items.map((it) => {
                      const itemAlloc = sewingAllocations
                        .filter((a) => a.production_order_item_id === it.id)
                        .reduce((s, a) => s + Number(a.allocated_qty ?? 0), 0);
                      const denom = Math.max(
                        itemAlloc,
                        Number(it.cut_completed_qty ?? 0),
                        Number(it.target_qty ?? 0)
                      );
                      const totRcv =
                        Number(it.good_received_qty) +
                        Number(it.defect_qty ?? 0) +
                        Number(it.shortage_qty ?? 0);
                      const rem = Math.max(0, denom - totRcv);
                      const done = rem === 0 && denom > 0;
                      return (
                        <tr key={it.id} className="whitespace-nowrap">
                          <td className="px-3 py-2 font-mono">{it.sku}</td>
                          <td className="px-3 py-2">
                            {it.product_name} ({it.color}/{it.size})
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {it.cut_completed_qty ?? 0}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-sky-600 dark:text-sky-400">
                            {itemAlloc}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                            {it.good_received_qty}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-rose-600">
                            {it.defect_qty ?? 0}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-amber-600 font-semibold">
                            {rem}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${
                                done
                                  ? "bg-emerald-600 text-white"
                                  : totRcv > 0
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              {done ? "Completed" : totRcv > 0 ? `Partial (${totRcv}/${denom})` : "Menunggu"}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-muted/40 border-t border-border font-bold whitespace-nowrap">
                    <tr>
                      <td colSpan={2} className="px-3 py-2">
                        TOTAL ({items.length} SKU)
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{metrics.cutTotal}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-sky-600 dark:text-sky-400">
                        {metrics.allocatedTotal}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                        {metrics.goodTotal}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-rose-600">
                        {metrics.defectTotal}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-amber-600">
                        {metrics.remaining}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{metrics.pct}%</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {sewingAllocations.length > 0 && (
                <div className="pt-1 space-y-1.5 text-xs">
                  <p className="font-semibold text-muted-foreground">
                    Progres Penerimaan per Vendor Penjahitan:
                  </p>
                  <div className="border border-border rounded-xl overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/40 border-b border-border whitespace-nowrap">
                        <tr>
                          <th className="text-left px-3 py-2">Vendor Penjahitan</th>
                          <th className="text-left px-3 py-2">SKU</th>
                          <th className="text-right px-3 py-2">Alokasi</th>
                          <th className="text-right px-3 py-2">Good</th>
                          <th className="text-right px-3 py-2">Defect</th>
                          <th className="text-right px-3 py-2">Sisa</th>
                          <th className="text-left px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {sewingAllocations.map((al) => {
                          const item = items.find((x) => x.id === al.production_order_item_id);
                          const tot = al.good_received_qty + al.defect_qty + al.shortage_qty;
                          const rem = Math.max(0, al.allocated_qty - tot);
                          const done = rem === 0 && al.allocated_qty > 0;
                          return (
                            <tr key={al.id} className="whitespace-nowrap">
                              <td className="px-3 py-2 font-medium">
                                {al.production_vendors?.name ?? al.vendor_name ?? "-"}
                              </td>
                              <td className="px-3 py-2 font-mono">{item?.sku ?? "-"}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{al.allocated_qty} pcs</td>
                              <td className="px-3 py-2 text-right tabular-nums text-emerald-600 font-semibold">
                                {al.good_received_qty}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-rose-600">
                                {al.defect_qty}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-amber-600 font-semibold">
                                {rem}
                              </td>
                              <td className="px-3 py-2">
                                <Badge variant={done ? "default" : "secondary"}>
                                  {done ? "Completed" : tot > 0 ? "Partial" : "Sewing"}
                                </Badge>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {receivings.length > 0 && (
                <div className="pt-2 space-y-1.5 text-xs">
                  <p className="font-semibold text-muted-foreground">
                    Riwayat Dokumen Penerimaan ({receivings.length}):
                  </p>
                  <div className="border border-border rounded-xl overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/40 border-b border-border whitespace-nowrap">
                        <tr>
                          <th className="text-left px-3 py-2">No. Penerimaan</th>
                          <th className="text-left px-3 py-2">Tanggal</th>
                          <th className="text-left px-3 py-2">PIC Penerima</th>
                          <th className="text-left px-3 py-2">Catatan QC</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {receivings.map((r) => (
                          <tr key={r.id}>
                            <td className="px-3 py-2 font-mono font-semibold whitespace-nowrap">
                              {r.receiving_no}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {formatDate(r.receiving_date)}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">{r.pic_receiver || "-"}</td>
                            <td className="px-3 py-2 text-muted-foreground">
                              {r.inspection_notes || "-"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: SURAT JALAN & TIMELINE */}
          {tab === "surat-jalan" && (
            <div className="space-y-4">
              {allSjVerified && (
                <div className="p-3 rounded-xl border border-emerald-500/50 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 text-xs flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Semua dokumen Surat Jalan ({deliveryOrders.length}) untuk PO ini telah terverifikasi.
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="space-y-2">
                  <h3 className="font-semibold text-sm">Dokumen Surat Jalan ({deliveryOrders.length})</h3>
                  {deliveryOrders.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Belum ada Surat Jalan untuk PO ini.
                    </p>
                  ) : (
                    deliveryOrders.map((doc) => (
                      <div
                        key={doc.id}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                          doc.verification_status === "VERIFIED"
                            ? "border-emerald-500/40 bg-emerald-500/5"
                            : "border-border bg-muted/20"
                        }`}
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-sm">{doc.sj_number}</span>
                            <Badge
                              variant={doc.verification_status === "VERIFIED" ? "default" : "secondary"}
                              className={
                                doc.verification_status === "VERIFIED"
                                  ? "bg-emerald-600 text-white"
                                  : "bg-amber-400/20 text-amber-800 dark:text-amber-300"
                              }
                            >
                              {doc.verification_status ?? doc.status}
                            </Badge>
                          </div>
                          <p className="text-muted-foreground mt-0.5">
                            {doc.recipient_name} · {formatDate(doc.issue_date)}
                          </p>
                        </div>
                        <Button size="sm" variant="outline" onClick={() => setPreviewSj(doc)}>
                          Preview / Cetak A4
                        </Button>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-2">
                  <h3 className="font-semibold text-sm">Timeline Progres Produksi</h3>
                  <div className="space-y-2 border-l-2 border-border pl-3">
                    {(order.production_order_events ?? []).map((ev) => (
                      <div key={ev.id} className="text-xs">
                        <p className="font-medium text-foreground">{ev.event_label}</p>
                        <p className="text-muted-foreground">
                          {formatDateTime(ev.created_at)} · {ev.profiles?.full_name ?? "Sistem"}
                          {ev.notes ? ` — ${ev.notes}` : ""}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {previewSj && (
        <SuratJalanPreviewModal
          doc={previewSj}
          onClose={() => setPreviewSj(null)}
          onUpdated={async () => {
            await Promise.all([loadStages(), onRefresh()]);
          }}
        />
      )}

      <ConfirmActionDialog
        open={Boolean(confirmReq)}
        onCancel={() => setConfirmReq(null)}
        onConfirm={executeConfirmedAction}
        loading={busy}
        title={confirmDialogMeta.title}
        description={confirmDialogMeta.desc}
        confirmLabel={confirmDialogMeta.label}
      />
    </MotionModal>
  );
}
