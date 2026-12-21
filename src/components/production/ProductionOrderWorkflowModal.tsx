"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Lock,
  PackageCheck,
  Scissors,
  Shirt,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionDialog, DateInputDDMMYY } from "@/components/kit/confirm-dialog";
import {
  SuratJalanPreviewModal,
  type SuratJalanDoc,
} from "@/components/production/SuratJalanPreviewModal";
import { formatDate, formatDateTime } from "@/lib/core/format";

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

interface FabricVerificationEntry {
  fabric_id: string;
  fabric_name?: string;
  color?: string;
  unit?: string;
  sent_qty: number;
  used_qty: number;
  damaged_qty: number;
  missing_qty: number;
  leftover_qty: number;
}

interface CutVerificationRow {
  id: string;
  fabric_sent_qty: number;
  cut_pcs_qty: number;
  fabric_used_qty: number;
  damaged_fabric_qty: number;
  missing_fabric_qty: number;
  leftover_fabric_qty: number;
  discrepancy_reason: string | null;
  discrepancy_confirmed: boolean;
  is_finalized: boolean;
  sku_breakdown?:
    | Array<{ production_order_item_id: string; cut_completed_qty: number }>
    | {
        skus?: Array<{ production_order_item_id: string; cut_completed_qty: number }>;
        fabrics?: FabricVerificationEntry[];
      }
    | null;
  verified_at: string;
  verifier?: { full_name: string } | null;
}

interface ReceivingRow {
  id: string;
  receiving_no: string;
  receiving_date: string;
  pic_receiver: string | null;
  inspection_notes: string | null;
  production_receiving_items?: Array<{
    id: string;
    production_order_item_id: string;
    good_qty: number;
    defect_qty: number;
    shortage_qty: number;
  }>;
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
  | { kind: "cmt_sj" }
  | { kind: "sewing_progress" };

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
  const [showCmtSjPanel, setShowCmtSjPanel] = useState(false);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const cutterVendors = vendors.filter((v) => v.vendor_category === "cutter");
  const cmtVendors = vendors.filter((v) => (v.vendor_category ?? "production") === "production");

  // Cutting Surat Jalan / dispatch form
  const [cutDispForm, setCutDispForm] = useState({
    cutter_vendor_id: order.cutter_vendor_id ?? cutterVendors[0]?.id ?? vendors[0]?.id ?? "",
    fabric_id: order.fabric_id,
    qty_sent: String(order.estimated_fabric_qty || 0),
    dispatch_date: new Date().toISOString().slice(0, 10),
    driver_name: "",
    vehicle_no: "",
    notes: "",
  });

  // Per-fabric verification inputs
  const poFabrics = useMemo(() => {
    const map = new Map<
      string,
      { fabric_id: string; fabric_name: string; color: string; unit: string; sent_qty: number }
    >();

    // From dispatches (verified or dispatched)
    for (const d of dispatches.filter((x) => (x.stage ?? "CUTTING") === "CUTTING" && x.fabric_id)) {
      const fid = String(d.fabric_id);
      const ref = fabrics.find((f) => f.id === fid);
      const prev = map.get(fid);
      map.set(fid, {
        fabric_id: fid,
        fabric_name: d.fabric_items?.name ?? ref?.name ?? order.fabric_items?.name ?? "Kain",
        color: d.fabric_items?.color ?? ref?.color ?? order.fabric_items?.color ?? "-",
        unit: d.fabric_items?.unit ?? d.unit ?? ref?.unit ?? "roll",
        sent_qty: (prev?.sent_qty ?? 0) + Number(d.qty_sent || 0),
      });
    }

    // From PO items with fabric_id
    for (const it of order.production_order_items ?? []) {
      const fid = it.fabric_id || order.fabric_id;
      if (!fid) continue;
      if (!map.has(fid)) {
        const ref = fabrics.find((f) => f.id === fid);
        map.set(fid, {
          fabric_id: fid,
          fabric_name: ref?.name ?? order.fabric_items?.name ?? "Kain",
          color: ref?.color ?? order.fabric_items?.color ?? "-",
          unit: ref?.unit ?? order.fabric_items?.unit ?? "roll",
          sent_qty: Number(it.estimated_fabric_qty || order.cutting_sent_fabric_qty || order.estimated_fabric_qty || 0),
        });
      }
    }

    if (map.size === 0 && order.fabric_id) {
      const ref = fabrics.find((f) => f.id === order.fabric_id);
      map.set(order.fabric_id, {
        fabric_id: order.fabric_id,
        fabric_name: order.fabric_items?.name ?? ref?.name ?? "Kain",
        color: order.fabric_items?.color ?? ref?.color ?? "-",
        unit: order.fabric_items?.unit ?? ref?.unit ?? "roll",
        sent_qty: Number(order.cutting_sent_fabric_qty || order.dispatched_fabric_qty || order.estimated_fabric_qty || 0),
      });
    }

    return Array.from(map.values());
  }, [dispatches, fabrics, order]);

  const [fabricVerifyDraft, setFabricVerifyDraft] = useState<
    Record<string, { sent_qty: string; used_qty: string; damaged_qty: string; missing_qty: string; leftover_qty: string }>
  >({});

  useEffect(() => {
    setFabricVerifyDraft((prev) => {
      const next: typeof prev = { ...prev };
      for (const f of poFabrics) {
        if (!next[f.fabric_id]) {
          next[f.fabric_id] = {
            sent_qty: String(f.sent_qty),
            used_qty: String(f.sent_qty),
            damaged_qty: "0",
            missing_qty: "0",
            leftover_qty: "0",
          };
        }
      }
      return next;
    });
  }, [poFabrics]);

  // Cutting SKU verification
  const [cutResult, setCutResult] = useState({
    discrepancy_reason: "",
    discrepancy_confirmed: false,
    notes: "",
    skuCutQty: Object.fromEntries(
      order.production_order_items.map((it) => [it.id, String(it.cut_completed_qty ?? 0)])
    ) as Record<string, string>,
  });

  // CMT Surat Jalan / dispatch form
  const [cmtForm, setCmtForm] = useState({
    vendor_id: order.vendor_id || cmtVendors[0]?.id || vendors[0]?.id || "",
    dispatch_date: new Date().toISOString().slice(0, 10),
    driver_name: "",
    vehicle_no: "",
    notes: "",
    skuSendQty: Object.fromEntries(
      order.production_order_items.map((it) => {
        const avail = Math.max(0, Number(it.cut_completed_qty ?? 0) - Number(it.cmt_dispatched_qty ?? 0));
        return [it.id, String(avail)];
      })
    ) as Record<string, string>,
  });

  const [sewingAddQty, setSewingAddQty] = useState("");

  async function loadStages() {
    const res = await fetch(`/api/production/stages?production_order_id=${order.id}`);
    const json = await res.json();
    if (res.ok) {
      setDispatches(json.dispatches ?? []);
      setCutVerifs(json.cuttingVerifications ?? []);
      setDeliveryOrders(json.deliveryOrders ?? []);
      setReceivings(json.receivings ?? []);
      if (Array.isArray(json.sewingAllocations)) {
        setSewingAllocations(json.sewingAllocations);
      }
    }
  }

  useEffect(() => {
    loadStages();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);

  // Determine stage lock / green states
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

  const isSewingLocked =
    ["COMPLETED", "PARTIALLY_RECEIVED", "RECEIVED_BY_WAREHOUSE"].includes(order.status) ||
    (Number(order.completed_sewing_qty || 0) > 0 &&
      Number(order.in_production_qty || 0) === 0 &&
      Number(order.completed_sewing_qty || 0) >=
        Math.max(Number(order.cut_completed_qty || 0), Number(order.target_qty || 0)));

  const effectiveTotalPcs = Math.max(
    Number(order.cut_completed_qty ?? 0),
    Number(order.cmt_dispatched_qty ?? 0),
    Number(order.target_qty ?? 0)
  );
  const totalReceivedAccounted =
    Number(order.good_received_qty || 0) +
    Number(order.defect_qty ?? 0) +
    Number(order.shortage_qty ?? 0);
  const pendingWhTotal = Math.max(0, effectiveTotalPcs - totalReceivedAccounted);
  const isReceivingComplete =
    effectiveTotalPcs > 0 && pendingWhTotal <= 0 && totalReceivedAccounted > 0;

  const allSjVerified =
    deliveryOrders.length > 0 &&
    deliveryOrders.every((d) => (d.verification_status ?? "PENDING_VERIFICATION") === "VERIFIED");

  const finalizedCuttingRecord = useMemo(
    () => cutVerifs.find((v) => v.is_finalized) ?? cutVerifs[0] ?? null,
    [cutVerifs]
  );

  const finalizedFabricSummary = useMemo<FabricVerificationEntry[]>(() => {
    const raw = finalizedCuttingRecord?.sku_breakdown;
    if (raw && !Array.isArray(raw) && Array.isArray(raw.fabrics) && raw.fabrics.length > 0) {
      return raw.fabrics;
    }
    if (finalizedCuttingRecord) {
      return [
        {
          fabric_id: order.fabric_id,
          fabric_name: order.fabric_items?.name ?? "Kain Utama",
          color: order.fabric_items?.color ?? "-",
          unit: order.fabric_items?.unit ?? "roll",
          sent_qty: Number(finalizedCuttingRecord.fabric_sent_qty ?? 0),
          used_qty: Number(finalizedCuttingRecord.fabric_used_qty ?? 0),
          damaged_qty: Number(finalizedCuttingRecord.damaged_fabric_qty ?? 0),
          missing_qty: Number(finalizedCuttingRecord.missing_fabric_qty ?? 0),
          leftover_qty: Number(finalizedCuttingRecord.leftover_fabric_qty ?? 0),
        },
      ];
    }
    return poFabrics.map((f) => ({
      fabric_id: f.fabric_id,
      fabric_name: f.fabric_name,
      color: f.color,
      unit: f.unit,
      sent_qty: f.sent_qty,
      used_qty: f.sent_qty,
      damaged_qty: Number(order.cutting_damaged_fabric_qty ?? 0),
      missing_qty: Number(order.cutting_missing_fabric_qty ?? 0),
      leftover_qty: Number(order.cutting_leftover_fabric_qty ?? 0),
    }));
  }, [finalizedCuttingRecord, order, poFabrics]);

  const cuttingSjs = useMemo(
    () => deliveryOrders.filter((d) => d.stage === "CUTTING" || d.sj_type === "FABRIC_TO_CUTTER"),
    [deliveryOrders]
  );
  const cmtSjs = useMemo(
    () => deliveryOrders.filter((d) => d.stage === "CMT" || d.sj_type === "CUT_GOODS_TO_CMT"),
    [deliveryOrders]
  );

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
      const fabric_results: FabricVerificationEntry[] = poFabrics.map((f) => {
        const d = fabricVerifyDraft[f.fabric_id] ?? {
          sent_qty: String(f.sent_qty),
          used_qty: String(f.sent_qty),
          damaged_qty: "0",
          missing_qty: "0",
          leftover_qty: "0",
        };
        return {
          fabric_id: f.fabric_id,
          fabric_name: f.fabric_name,
          color: f.color,
          unit: f.unit,
          sent_qty: Number(d.sent_qty || 0),
          used_qty: Number(d.used_qty || 0),
          damaged_qty: Number(d.damaged_qty || 0),
          missing_qty: Number(d.missing_qty || 0),
          leftover_qty: Number(d.leftover_qty || 0),
        };
      });

      const res = await fetch("/api/production/stages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify_cutting_result",
          production_order_id: order.id,
          fabric_sent_qty: fabric_results.reduce((s, r) => s + r.sent_qty, 0),
          fabric_used_qty: fabric_results.reduce((s, r) => s + r.used_qty, 0),
          damaged_fabric_qty: fabric_results.reduce((s, r) => s + r.damaged_qty, 0),
          missing_fabric_qty: fabric_results.reduce((s, r) => s + r.missing_qty, 0),
          leftover_fabric_qty: fabric_results.reduce((s, r) => s + r.leftover_qty, 0),
          fabric_results,
          discrepancy_reason: cutResult.discrepancy_reason || null,
          discrepancy_confirmed: cutResult.discrepancy_confirmed,
          is_finalized: req.finalize,
          notes: cutResult.notes || null,
          sku_results: order.production_order_items.map((it) => ({
            production_order_item_id: it.id,
            cut_completed_qty: Number(cutResult.skuCutQty[it.id] || 0),
          })),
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
          ? "Pemotongan selesai & terkunci. Hasil potong siap dikirim ke Vendor CMT."
          : "Verifikasi pemotongan parsial berhasil disimpan."
      );
      await Promise.all([loadStages(), onRefresh()]);
      return;
    }

    if (req.kind === "cmt_sj") {
      const items = order.production_order_items
        .map((it) => ({
          production_order_item_id: it.id,
          pcs_qty: Number(cmtForm.skuSendQty[it.id] || 0),
        }))
        .filter((x) => x.pcs_qty > 0);

      if (items.length === 0) {
        setBusy(false);
        setError("Minimal 1 SKU harus memiliki kuantitas kirim > 0.");
        return;
      }

      const res = await fetch("/api/production/stages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cmt_dispatch",
          production_order_id: order.id,
          vendor_id: cmtForm.vendor_id,
          dispatch_date: cmtForm.dispatch_date,
          driver_name: cmtForm.driver_name || null,
          vehicle_no: cmtForm.vehicle_no || null,
          notes: cmtForm.notes || null,
          idempotency_key: `cmt-dsp-${order.id}-${Date.now()}`,
          items,
        }),
      });
      const json = await res.json();
      setBusy(false);
      if (!res.ok) {
        setError(json.error ?? "Gagal menerbitkan Surat Jalan CMT");
        return;
      }
      setMsg(`Surat Jalan CMT ${json.suratJalan?.sj_number ?? ""} berhasil dibuat.`);
      setShowCmtSjPanel(false);
      await Promise.all([loadStages(), onRefresh()]);
      return;
    }

    if (req.kind === "sewing_progress") {
      const qty = Number(sewingAddQty);
      if (!Number.isFinite(qty) || qty <= 0) {
        setBusy(false);
        setError("Masukkan jumlah selesai jahit (> 0 pcs).");
        return;
      }
      const res = await fetch("/api/production/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: order.id,
          action: "update_sewing_progress",
          quantity: qty,
        }),
      });
      const json = await res.json();
      setBusy(false);
      if (!res.ok) {
        setError(json.error ?? "Gagal mencatat hasil jahit");
        return;
      }
      setSewingAddQty("");
      setMsg(`Hasil jahit +${qty} pcs berhasil diverifikasi.`);
      await Promise.all([loadStages(), onRefresh()]);
    }
  }

  useEffect(() => {
    setCmtForm((prev) => ({
      ...prev,
      skuSendQty: Object.fromEntries(
        order.production_order_items.map((it) => {
          const avail = Math.max(0, Number(it.cut_completed_qty ?? 0) - Number(it.cmt_dispatched_qty ?? 0));
          return [it.id, String(avail)];
        })
      ),
    }));
  }, [order.production_order_items]);

  const cutAvailableTotal = Math.max(
    0,
    Number(order.cut_completed_qty ?? 0) - Number(order.cmt_dispatched_qty ?? 0)
  );

  const uniqueSewingVendorNames = useMemo(() => {
    const names = new Set<string>();
    for (const al of sewingAllocations) {
      const n = al.production_vendors?.name ?? al.vendor_name;
      if (n) names.add(n);
    }
    if (names.size === 0 && order.production_vendors?.name) {
      names.add(order.production_vendors.name);
    }
    return Array.from(names);
  }, [sewingAllocations, order.production_vendors]);

  const confirmDialogMeta = useMemo(() => {
    if (!confirmReq) return { title: "", desc: "", label: "Ya, Lanjutkan" };
    if (confirmReq.kind === "cut_sj") {
      return {
        title: "Terbitkan Surat Jalan Pemotong?",
        desc: `Buat dokumen Surat Jalan pengiriman ${cutDispForm.qty_sent} kain ke vendor pemotong?`,
        label: "Ya, Buat Surat Jalan",
      };
    }
    if (confirmReq.kind === "verify_dispatch") {
      return {
        title: `Verifikasi Penerimaan Pengiriman ${confirmReq.dispatchNo}?`,
        desc: "Pengiriman dan Surat Jalan akan ditandai TERVERIFIKASI.",
        label: "Ya, Verifikasi",
      };
    }
    if (confirmReq.kind === "save_cutting") {
      return {
        title: confirmReq.finalize ? "Selesaikan & Kunci Pemotongan?" : "Simpan Verifikasi Pemotongan?",
        desc: confirmReq.finalize
          ? "Setelah difinalisasi, halaman Pemotongan akan dikunci (hijau) dan hanya menampilkan tabel ringkasan."
          : "Simpan update kain (rusak/hilang/sisa) & jumlah hasil potong sementara.",
        label: confirmReq.finalize ? "Ya, Selesaikan & Kunci" : "Ya, Simpan Update",
      };
    }
    if (confirmReq.kind === "cmt_sj") {
      return {
        title: "Terbitkan Surat Jalan CMT?",
        desc: "Buat Surat Jalan pengiriman hasil potong ke vendor penjahit CMT?",
        label: "Ya, Buat Surat Jalan CMT",
      };
    }
    return {
      title: "Verifikasi Barang Selesai Jahit?",
      desc: `Tambahkan ${sewingAddQty || 0} pcs sebagai barang selesai jahit pada PO ${order.po_number}?`,
      label: "Ya, Simpan Hasil Jahit",
    };
  }, [confirmReq, cutDispForm.qty_sent, sewingAddQty, order.po_number]);

  const tabDefs = [
    { id: "cutting" as const, label: "1. Pemotongan", icon: Scissors, done: isCuttingLocked },
    { id: "cmt" as const, label: "2. Penjahitan / CMT", icon: Shirt, done: isSewingLocked },
    {
      id: "receiving" as const,
      label: `3. Penerimaan (${order.good_received_qty}/${order.target_qty})`,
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

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-5 bg-black/55 backdrop-blur-[1px]">
      <div className="bg-card text-foreground border border-border rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-border bg-muted/30">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold font-mono">{order.po_number}</h2>
              <Badge variant="outline">{order.status}</Badge>
              <span className="text-xs text-muted-foreground">
                Target: <strong>{order.target_qty} pcs</strong> · Potong:{" "}
                <strong>{order.cut_completed_qty ?? 0}</strong> · CMT:{" "}
                <strong>{order.cmt_dispatched_qty ?? 0}</strong> · Warehouse:{" "}
                <strong className="text-emerald-600">
                  {order.good_received_qty}/{order.target_qty} pcs
                </strong>
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Tgl Order: {formatDate(order.order_date)} · Vendor Cutting:{" "}
              <strong>{order.cutter_vendor?.name ?? "-"}</strong> · Kain: {order.fabric_items?.name ?? "-"} (
              {order.fabric_items?.color ?? ""}) · Vendor Jahit:{" "}
              <strong>{uniqueSewingVendorNames.length > 0 ? uniqueSewingVendorNames.join(", ") : "Belum dialokasikan"}</strong>
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Step Tabs with Green Completion State */}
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
                      ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                      : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/50 hover:bg-emerald-500/25"
                    : active
                    ? "bg-primary text-primary-foreground border-primary shadow-xs"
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
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600">
              {error}
            </div>
          )}
          {msg && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700">
              {msg}
            </div>
          )}

          {/* TAB 1: PEMOTONGAN */}
          {tab === "cutting" && (
            <div className="space-y-4">
              {/* Dedicated Surat Jalan Action Bar */}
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
                            ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-700"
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
                    {showCutSjPanel ? "Tutup Form Surat Jalan" : "Surat Jalan Pemotong"}
                  </Button>
                )}
              </div>

              {/* Dedicated Collapsible Surat Jalan Form */}
              {showCutSjPanel && !isCuttingLocked && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setConfirmReq({ kind: "cut_sj" });
                  }}
                  className="rounded-xl border border-primary/30 bg-primary/5 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs"
                >
                  <div className="sm:col-span-3 flex items-center justify-between">
                    <span className="font-semibold text-sm">Buat Surat Jalan Pengiriman Kain ke Pemotong</span>
                  </div>
                  <div>
                    <label className="block text-muted-foreground mb-1">Vendor Pemotong</label>
                    <select
                      required
                      value={cutDispForm.cutter_vendor_id}
                      onChange={(e) => setCutDispForm({ ...cutDispForm, cutter_vendor_id: e.target.value })}
                      className="w-full h-9 rounded-lg border border-border bg-background px-2"
                    >
                      <option value="">Pilih Pemotong...</option>
                      {vendors.map((v) => (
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
                      className="w-full h-9 rounded-lg border border-border bg-background px-2"
                    >
                      {fabrics.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name} ({f.color}) — Sisa: {f.available_qty ?? 0} {f.unit}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-muted-foreground mb-1">
                      Kuantitas Kain ({order.fabric_items?.unit ?? "roll"})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.1"
                      required
                      value={cutDispForm.qty_sent}
                      onChange={(e) => setCutDispForm({ ...cutDispForm, qty_sent: e.target.value })}
                      className="w-full h-9 rounded-lg border border-border bg-background px-3"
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
                    className="h-9 rounded-lg border border-border bg-background px-3"
                  />
                  <input
                    placeholder="No. Kendaraan / Catatan"
                    value={cutDispForm.vehicle_no}
                    onChange={(e) => setCutDispForm({ ...cutDispForm, vehicle_no: e.target.value })}
                    className="h-9 rounded-lg border border-border bg-background px-3"
                  />
                  <div className="sm:col-span-3 flex justify-end gap-2">
                    <Button type="submit" size="sm" disabled={busy}>
                      Terbitkan Surat Jalan Pemotong
                    </Button>
                  </div>
                </form>
              )}

              {/* FINAL LOCKED STEP 3 READ-ONLY TABLE */}
              {isCuttingLocked ? (
                <div className="space-y-4 rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4">
                  <div className="flex items-center justify-between gap-2 text-emerald-700 dark:text-emerald-300">
                    <div className="flex items-center gap-2 font-semibold text-sm">
                      <Lock className="h-4 w-4" />
                      Step 3 — Pemotongan Selesai &amp; Terkunci (Read-Only)
                    </div>
                    <Badge className="bg-emerald-600 text-white">Selesai &amp; Terverifikasi</Badge>
                  </div>

                  {/* Step 3 Fabric Summary Table */}
                  <div className="border border-emerald-500/30 rounded-xl overflow-x-auto bg-background">
                    <table className="w-full text-xs">
                      <thead className="bg-emerald-500/10 border-b border-emerald-500/20 whitespace-nowrap">
                        <tr>
                          <th className="text-left px-3 py-2">Jenis Kain &amp; Warna</th>
                          <th className="text-right px-3 py-2">Terkirim</th>
                          <th className="text-right px-3 py-2">Terpakai</th>
                          <th className="text-right px-3 py-2">Rusak</th>
                          <th className="text-right px-3 py-2">Hilang</th>
                          <th className="text-right px-3 py-2">Sisa</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {finalizedFabricSummary.map((fb) => (
                          <tr key={fb.fabric_id} className="whitespace-nowrap">
                            <td className="px-3 py-2 font-medium">
                              {fb.fabric_name} ({fb.color})
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {fb.sent_qty} {fb.unit ?? ""}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums font-medium">
                              {fb.used_qty} {fb.unit ?? ""}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-rose-600">
                              {fb.damaged_qty} {fb.unit ?? ""}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-rose-600">
                              {fb.missing_qty} {fb.unit ?? ""}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-emerald-600 font-semibold">
                              {fb.leftover_qty} {fb.unit ?? ""}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Step 3 SKU Cut Summary Table */}
                  <div className="border border-emerald-500/30 rounded-xl overflow-x-auto bg-background">
                    <table className="w-full text-xs">
                      <thead className="bg-emerald-500/10 border-b border-emerald-500/20 whitespace-nowrap">
                        <tr>
                          <th className="text-left px-3 py-2">SKU</th>
                          <th className="text-left px-3 py-2">Produk / Varian</th>
                          <th className="text-right px-3 py-2">Rencana</th>
                          <th className="text-right px-3 py-2">Hasil Potong Selesai</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {order.production_order_items.map((it) => (
                          <tr key={it.id} className="whitespace-nowrap">
                            <td className="px-3 py-2 font-mono">{it.sku}</td>
                            <td className="px-3 py-2">
                              {it.product_name} ({it.color}/{it.size})
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">{it.target_qty} pcs</td>
                            <td className="px-3 py-2 text-right tabular-nums font-bold text-emerald-600">
                              {it.cut_completed_qty ?? 0} pcs
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <>
                  {/* Pending cutting dispatches quick verification */}
                  {dispatches.filter((d) => (d.stage ?? "CUTTING") === "CUTTING").length > 0 && (
                    <div className="space-y-2 rounded-xl border border-border p-3 bg-muted/15">
                      <p className="text-xs font-semibold text-muted-foreground">Status Pengiriman Kain ke Pemotong:</p>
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
                                    : "bg-amber-400/20 text-amber-800"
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
                                  <CheckCircle2 className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                                  Verifikasi Sampai
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                    </div>
                  )}

                  {/* Step 1: Verifikasi Kain Sampai per Jenis Kain (Rusak, Hilang, Sisa columns) */}
                  <div className="rounded-xl border border-border p-4 space-y-3">
                    <h3 className="font-semibold text-sm flex items-center gap-2">
                      <ClipboardCheck className="h-4 w-4 text-amber-600" />
                      Step 1 — Verifikasi Kain per Jenis Kain (Terpakai, Rusak, Hilang, Sisa)
                    </h3>
                    <div className="border border-border rounded-xl overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-muted/50 border-b border-border whitespace-nowrap">
                          <tr>
                            <th className="text-left px-3 py-2">Jenis Kain &amp; Warna</th>
                            <th className="text-right px-2 py-2">Terkirim</th>
                            <th className="text-right px-2 py-2">Terpakai</th>
                            <th className="text-right px-2 py-2">Rusak</th>
                            <th className="text-right px-2 py-2">Hilang</th>
                            <th className="text-right px-2 py-2">Sisa</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {poFabrics.map((f) => {
                            const val = fabricVerifyDraft[f.fabric_id] ?? {
                              sent_qty: String(f.sent_qty),
                              used_qty: String(f.sent_qty),
                              damaged_qty: "0",
                              missing_qty: "0",
                              leftover_qty: "0",
                            };
                            const updateField = (
                              field: "sent_qty" | "used_qty" | "damaged_qty" | "missing_qty" | "leftover_qty",
                              v: string
                            ) => {
                              setFabricVerifyDraft((prev) => ({
                                ...prev,
                                [f.fabric_id]: { ...val, [field]: v },
                              }));
                            };
                            return (
                              <tr key={f.fabric_id} className="whitespace-nowrap">
                                <td className="px-3 py-2 font-medium">
                                  {f.fabric_name} ({f.color}) <span className="text-muted-foreground">{f.unit}</span>
                                </td>
                                {(["sent_qty", "used_qty", "damaged_qty", "missing_qty", "leftover_qty"] as const).map(
                                  (fld) => (
                                    <td key={fld} className="px-2 py-2 text-right">
                                      <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        value={val[fld]}
                                        onChange={(e) => updateField(fld, e.target.value)}
                                        className="w-20 h-8 rounded border border-border bg-background px-2 text-right tabular-nums"
                                      />
                                    </td>
                                  )
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Step 2: Verifikasi Barang Selesai Dipotong (per SKU) */}
                  <div className="rounded-xl border border-border p-4 space-y-4">
                    <h3 className="font-semibold text-sm flex items-center gap-2">
                      <Scissors className="h-4 w-4 text-emerald-600" />
                      Step 2 — Verifikasi Barang Selesai Dipotong per SKU
                    </h3>
                    <div className="border border-border rounded-xl overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-muted/50 border-b border-border whitespace-nowrap">
                          <tr>
                            <th className="text-left px-3 py-2">SKU</th>
                            <th className="text-left px-3 py-2">Produk / Varian</th>
                            <th className="text-right px-3 py-2">Roll Digunakan</th>
                            <th className="text-right px-3 py-2">Hasil Cutting Aktual (pcs)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {order.production_order_items.map((it) => (
                            <tr key={it.id} className="whitespace-nowrap">
                              <td className="px-3 py-2 font-mono">{it.sku}</td>
                              <td className="px-3 py-2">
                                {it.product_name} ({it.color}/{it.size})
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {it.estimated_fabric_qty ?? 0} roll
                              </td>
                              <td className="px-3 py-2 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  value={cutResult.skuCutQty[it.id] ?? "0"}
                                  onChange={(e) =>
                                    setCutResult({
                                      ...cutResult,
                                      skuCutQty: { ...cutResult.skuCutQty, [it.id]: e.target.value },
                                    })
                                  }
                                  className="w-24 h-8 rounded border border-border bg-background px-2 text-right tabular-nums"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="text-xs space-y-2">
                      <label className="block text-muted-foreground">
                        Alasan Selisih / Catatan Verifikasi (wajib diisi jika terdapat rusak/hilang atau potong &lt; target)
                      </label>
                      <input
                        placeholder="Catatan hasil pemotongan atau alasan selisih kain..."
                        value={cutResult.discrepancy_reason}
                        onChange={(e) => setCutResult({ ...cutResult, discrepancy_reason: e.target.value })}
                        className="w-full h-9 rounded-lg border border-border bg-background px-3"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={cutResult.discrepancy_confirmed}
                        onChange={(e) => setCutResult({ ...cutResult, discrepancy_confirmed: e.target.checked })}
                      />
                      Saya memverifikasi hasil potong dan mengonfirmasi catatan kain rusak/hilang/sisa.
                    </label>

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
                        disabled={busy}
                        onClick={() => setConfirmReq({ kind: "save_cutting", finalize: true })}
                      >
                        Selesaikan &amp; Kunci Pemotongan
                      </Button>
                    </div>

                    {cutVerifs.length > 0 && (
                      <div className="pt-3 border-t border-border/60 space-y-1.5 text-xs">
                        <p className="font-semibold text-muted-foreground">Riwayat Update Pemotongan:</p>
                        {cutVerifs.map((v) => (
                          <div key={v.id} className="p-2 rounded-lg bg-muted/30 flex flex-wrap justify-between gap-2">
                            <span>
                              Selesai: <strong>{v.cut_pcs_qty} pcs</strong> · Terpakai: {v.fabric_used_qty} · Rusak:{" "}
                              {v.damaged_fabric_qty} · Hilang: {v.missing_fabric_qty} · Sisa: {v.leftover_fabric_qty}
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

          {/* TAB 2: PENJAHITAN / CMT */}
          {tab === "cmt" && (
            <div className="space-y-4">
              {/* Dedicated Surat Jalan CMT Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-border bg-muted/20">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold">Surat Jalan CMT:</span>
                  {cmtSjs.length === 0 ? (
                    <span className="text-muted-foreground">Belum ada Surat Jalan CMT.</span>
                  ) : (
                    cmtSjs.map((sj) => (
                      <button
                        key={sj.id}
                        type="button"
                        onClick={() => setPreviewSj(sj)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border font-mono text-[11px] transition-colors ${
                          sj.verification_status === "VERIFIED"
                            ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-700"
                            : "bg-background border-border hover:bg-muted"
                        }`}
                      >
                        <FileText className="h-3 w-3" />
                        {sj.sj_number}
                      </button>
                    ))
                  )}
                </div>
                {!isSewingLocked && (
                  <Button
                    type="button"
                    size="sm"
                    variant={showCmtSjPanel ? "default" : "outline"}
                    disabled={cutAvailableTotal <= 0 && !showCmtSjPanel}
                    onClick={() => setShowCmtSjPanel((v) => !v)}
                  >
                    <FileText className="h-3.5 w-3.5 mr-1.5" />
                    {showCmtSjPanel ? "Tutup Form Surat Jalan" : `Surat Jalan CMT (${cutAvailableTotal} pcs)`}
                  </Button>
                )}
              </div>

              {/* Dedicated Collapsible CMT Surat Jalan Form */}
              {showCmtSjPanel && !isSewingLocked && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setConfirmReq({ kind: "cmt_sj" });
                  }}
                  className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-sm">Buat Surat Jalan Pengiriman Hasil Potong ke Vendor CMT</span>
                    <Badge variant="outline">Tersedia: {cutAvailableTotal} pcs</Badge>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-muted-foreground mb-1">Vendor CMT</label>
                      <select
                        required
                        value={cmtForm.vendor_id}
                        onChange={(e) => setCmtForm({ ...cmtForm, vendor_id: e.target.value })}
                        className="w-full h-9 rounded-lg border border-border bg-background px-2"
                      >
                        <option value="">Pilih Vendor Penjahitan...</option>
                        {(cmtVendors.length > 0 ? cmtVendors : vendors).map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} ({v.work_type})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-muted-foreground mb-1">Tanggal Kirim</label>
                      <DateInputDDMMYY
                        required
                        value={cmtForm.dispatch_date}
                        onChange={(v) => setCmtForm({ ...cmtForm, dispatch_date: v })}
                        className="w-full"
                      />
                    </div>
                    <div>
                      <label className="block text-muted-foreground mb-1">Supir / No. Kendaraan</label>
                      <input
                        placeholder="Nama kurir / plat"
                        value={cmtForm.driver_name}
                        onChange={(e) => setCmtForm({ ...cmtForm, driver_name: e.target.value })}
                        className="w-full h-9 rounded-lg border border-border bg-background px-3"
                      />
                    </div>
                  </div>
                  <div className="border border-border rounded-xl overflow-x-auto bg-background">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/50 border-b border-border whitespace-nowrap">
                        <tr>
                          <th className="text-left px-3 py-2">SKU</th>
                          <th className="text-right px-3 py-2">Hasil Potong</th>
                          <th className="text-right px-3 py-2">Sudah ke CMT</th>
                          <th className="text-right px-3 py-2">Sisa Tersedia</th>
                          <th className="text-right px-3 py-2">Kirim Sekarang (pcs)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {order.production_order_items.map((it) => {
                          const avail = Math.max(0, Number(it.cut_completed_qty ?? 0) - Number(it.cmt_dispatched_qty ?? 0));
                          return (
                            <tr key={it.id} className="whitespace-nowrap">
                              <td className="px-3 py-2 font-mono">{it.sku}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{it.cut_completed_qty ?? 0}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{it.cmt_dispatched_qty ?? 0}</td>
                              <td className="px-3 py-2 text-right font-semibold tabular-nums">{avail}</td>
                              <td className="px-3 py-2 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  max={avail}
                                  value={cmtForm.skuSendQty[it.id] ?? "0"}
                                  onChange={(e) =>
                                    setCmtForm({
                                      ...cmtForm,
                                      skuSendQty: { ...cmtForm.skuSendQty, [it.id]: e.target.value },
                                    })
                                  }
                                  className="w-24 h-8 rounded border border-border bg-background px-2 text-right tabular-nums"
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={busy || cutAvailableTotal <= 0}>
                      Terbitkan Surat Jalan CMT
                    </Button>
                  </div>
                </form>
              )}

              {/* Locked Green Read-Only View When All Sewing Verified */}
              {isSewingLocked ? (
                <div className="space-y-4 rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4">
                  <div className="flex items-center justify-between gap-2 text-emerald-700 dark:text-emerald-300">
                    <div className="flex items-center gap-2 font-semibold text-sm">
                      <Lock className="h-4 w-4" />
                      Penjahitan Selesai &amp; Terkunci (Read-Only)
                    </div>
                    <Badge className="bg-emerald-600 text-white">
                      {order.completed_sewing_qty} / {order.target_qty} pcs Terjahit
                    </Badge>
                  </div>

                  <div className="border border-emerald-500/30 rounded-xl overflow-x-auto bg-background">
                    <table className="w-full text-xs">
                      <thead className="bg-emerald-500/10 border-b border-emerald-500/20 whitespace-nowrap">
                        <tr>
                          <th className="text-left px-3 py-2">SKU</th>
                          <th className="text-left px-3 py-2">Produk</th>
                          <th className="text-right px-3 py-2">Rencana</th>
                          <th className="text-right px-3 py-2">Hasil Potong</th>
                          <th className="text-right px-3 py-2">Dikirim CMT</th>
                          <th className="text-right px-3 py-2">Status Jahit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {order.production_order_items.map((it) => (
                          <tr key={it.id} className="whitespace-nowrap">
                            <td className="px-3 py-2 font-mono">{it.sku}</td>
                            <td className="px-3 py-2">
                              {it.product_name} ({it.color}/{it.size})
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">{it.target_qty} pcs</td>
                            <td className="px-3 py-2 text-right tabular-nums">{it.cut_completed_qty ?? 0} pcs</td>
                            <td className="px-3 py-2 text-right tabular-nums">{it.cmt_dispatched_qty ?? 0} pcs</td>
                            <td className="px-3 py-2 text-right font-semibold text-emerald-600">Selesai Jahit</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <>
                  {dispatches.filter((d) => d.stage === "CMT").length > 0 && (
                    <div className="space-y-2 rounded-xl border border-border p-3 bg-muted/15">
                      <p className="text-xs font-semibold text-muted-foreground">Pengiriman Hasil Potong ke Vendor CMT:</p>
                      {dispatches
                        .filter((d) => d.stage === "CMT")
                        .map((d) => (
                          <div
                            key={d.id}
                            className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-background border border-border text-xs"
                          >
                            <div className="whitespace-nowrap">
                              <span className="font-mono font-semibold">{d.dispatch_no}</span> ·{" "}
                              <span>{d.production_vendors?.name ?? "-"}</span> ·{" "}
                              <strong>{d.pcs_qty ?? d.qty_sent} pcs</strong> · {formatDate(d.dispatch_date)}
                            </div>
                            <div className="flex items-center gap-2">
                              <Badge
                                variant={d.verification_status === "VERIFIED" ? "default" : "secondary"}
                                className={
                                  d.verification_status === "VERIFIED"
                                    ? "bg-emerald-600 text-white"
                                    : "bg-amber-400/20 text-amber-800"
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
                                  Verifikasi &amp; Mulai Jahit
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                    </div>
                  )}

                  {/* Step 1: Verifikasi Barang Jadi (Update Progres Jahit) */}
                  <div className="rounded-xl border border-border p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-sm">Step 1 — Verifikasi Barang Jadi / Selesai Jahit (Update)</p>
                        <p className="text-muted-foreground mt-0.5">
                          Dikirim CMT: <strong>{order.cmt_dispatched_qty ?? 0} pcs</strong> · Sedang dijahit:{" "}
                          <strong className="text-blue-600">{order.in_production_qty} pcs</strong> · Selesai dijahit:{" "}
                          <strong className="text-emerald-600">{order.completed_sewing_qty} pcs</strong>
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          placeholder="Qty selesai jahit"
                          value={sewingAddQty}
                          onChange={(e) => setSewingAddQty(e.target.value)}
                          className="w-36 h-9 rounded-lg border border-border bg-background px-3 tabular-nums"
                        />
                        <Button
                          size="sm"
                          disabled={busy || !sewingAddQty}
                          onClick={() => setConfirmReq({ kind: "sewing_progress" })}
                        >
                          Verifikasi Selesai Jahit
                        </Button>
                      </div>
                    </div>

                    <div className="border border-border rounded-xl overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-muted/50 border-b border-border whitespace-nowrap">
                          <tr>
                            <th className="text-left px-3 py-2">SKU</th>
                            <th className="text-left px-3 py-2">Produk</th>
                            <th className="text-right px-3 py-2">Hasil Cutting</th>
                            <th className="text-right px-3 py-2">Sudah Dialokasikan</th>
                            <th className="text-right px-3 py-2">Belum Dialokasikan</th>
                            <th className="text-left px-3 py-2">Distribusi Vendor Penjahitan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {order.production_order_items.map((it) => {
                            const cutQty = Number(it.cut_completed_qty ?? 0);
                            const allocQty = Number(it.cmt_dispatched_qty ?? 0);
                            const unallocated = Math.max(0, cutQty - allocQty);
                            const itemAllocs = sewingAllocations.filter((a) => a.production_order_item_id === it.id);
                            return (
                              <tr key={it.id} className="whitespace-nowrap">
                                <td className="px-3 py-2 font-mono">{it.sku}</td>
                                <td className="px-3 py-2">
                                  {it.product_name} ({it.color}/{it.size})
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums font-medium">{cutQty} pcs</td>
                                <td className="px-3 py-2 text-right tabular-nums text-sky-600 font-medium">
                                  {allocQty} pcs
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums font-semibold text-amber-600">
                                  {unallocated} pcs
                                </td>
                                <td className="px-3 py-2">
                                  {itemAllocs.length === 0 ? (
                                    <span className="text-muted-foreground">Belum ada alokasi vendor</span>
                                  ) : (
                                    <div className="flex flex-wrap gap-1">
                                      {itemAllocs.map((al) => (
                                        <Badge key={al.id} variant="outline" className="text-[11px] font-normal">
                                          {al.production_vendors?.name ?? al.vendor_name ?? "Vendor"}: {al.allocated_qty} pcs
                                        </Badge>
                                      ))}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 3: PENERIMAAN WAREHOUSE (READ-ONLY TABLE) */}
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
                  <p className="font-semibold">
                    Penerimaan Warehouse (Read-Only):{" "}
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {totalReceivedAccounted}/{effectiveTotalPcs} pcs (Good: {order.good_received_qty} · Defect:{" "}
                      {order.defect_qty ?? 0})
                    </span>{" "}
                    · Sisa alokasi: <strong>{pendingWhTotal} pcs</strong> (
                    {effectiveTotalPcs > 0
                      ? Math.min(100, Math.round((totalReceivedAccounted / effectiveTotalPcs) * 100))
                      : 0}
                    %)
                  </p>
                  <p className="text-muted-foreground mt-0.5">
                    Semua proses input penerimaan dilakukan melalui menu <strong>Warehouse &gt; Stock In</strong>.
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
                      <th className="text-right px-3 py-2">Hasil Cutting</th>
                      <th className="text-right px-3 py-2">Alokasi CMT</th>
                      <th className="text-right px-3 py-2">Good</th>
                      <th className="text-right px-3 py-2">Defect</th>
                      <th className="text-right px-3 py-2">Total Diterima</th>
                      <th className="text-right px-3 py-2">Sisa</th>
                      <th className="text-left px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {order.production_order_items.map((it) => {
                      const denom = Math.max(
                        Number(it.cmt_dispatched_qty ?? 0),
                        Number(it.cut_completed_qty ?? 0),
                        Number(it.target_qty ?? 0)
                      );
                      const totRcv =
                        Number(it.good_received_qty) +
                        Number(it.defect_qty ?? 0) +
                        Number(it.shortage_qty ?? 0);
                      const rem = Math.max(0, denom - totRcv);
                      const done = rem === 0 && denom > 0;
                      const pct = denom > 0 ? Math.min(100, Math.round((totRcv / denom) * 100)) : 0;
                      return (
                        <tr key={it.id} className="whitespace-nowrap">
                          <td className="px-3 py-2 font-mono">{it.sku}</td>
                          <td className="px-3 py-2">
                            {it.product_name} ({it.color}/{it.size})
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{it.cut_completed_qty ?? it.target_qty}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{it.cmt_dispatched_qty ?? 0}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-emerald-600 font-semibold">
                            {it.good_received_qty}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-rose-600">{it.defect_qty ?? 0}</td>
                          <td className="px-3 py-2 text-right tabular-nums font-medium">
                            {totRcv} ({pct}%)
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-amber-600 font-semibold">{rem}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${
                                done
                                  ? "bg-emerald-600 text-white"
                                  : totRcv > 0
                                  ? "bg-emerald-500/15 text-emerald-700"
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
                </table>
              </div>

              {sewingAllocations.length > 0 && (
                <div className="pt-1 space-y-1.5 text-xs">
                  <p className="font-semibold text-muted-foreground">Progres Penerimaan per Vendor Penjahitan:</p>
                  <div className="border border-border rounded-xl overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/40 border-b border-border whitespace-nowrap">
                        <tr>
                          <th className="text-left px-3 py-2">Vendor Penjahitan</th>
                          <th className="text-left px-3 py-2">SKU</th>
                          <th className="text-right px-3 py-2">Alokasi</th>
                          <th className="text-right px-3 py-2">Good</th>
                          <th className="text-right px-3 py-2">Defect</th>
                          <th className="text-right px-3 py-2">Total</th>
                          <th className="text-right px-3 py-2">Sisa</th>
                          <th className="text-left px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {sewingAllocations.map((al) => {
                          const item = order.production_order_items.find(
                            (x) => x.id === al.production_order_item_id
                          );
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
                              <td className="px-3 py-2 text-right tabular-nums text-rose-600">{al.defect_qty}</td>
                              <td className="px-3 py-2 text-right tabular-nums font-medium">
                                {tot}/{al.allocated_qty}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-amber-600 font-semibold">{rem}</td>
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
                  <p className="font-semibold text-muted-foreground">Riwayat Dokumen Penerimaan ({receivings.length}):</p>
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
                            <td className="px-3 py-2 font-mono font-semibold whitespace-nowrap">{r.receiving_no}</td>
                            <td className="px-3 py-2 whitespace-nowrap">{formatDate(r.receiving_date)}</td>
                            <td className="px-3 py-2 whitespace-nowrap">{r.pic_receiver || "-"}</td>
                            <td className="px-3 py-2 text-muted-foreground">{r.inspection_notes || "-"}</td>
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
                <div className="p-3 rounded-xl border border-emerald-500/50 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 text-xs flex items-center justify-between">
                  <span className="font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Semua dokumen Surat Jalan ({deliveryOrders.length}) untuk PO ini telah terverifikasi.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="space-y-2">
                  <h3 className="font-semibold text-sm">Dokumen Surat Jalan ({deliveryOrders.length})</h3>
                  {deliveryOrders.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Belum ada Surat Jalan untuk PO ini. Buat melalui tombol Surat Jalan di tab Pemotongan atau Penjahitan.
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
                                  : "bg-amber-400/20 text-amber-800"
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
    </div>
  );
}
