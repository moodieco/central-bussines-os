"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Layers, ClipboardList, Search, ShieldAlert, X } from "lucide-react";
import { PageHeader } from "@/components/kit/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatIDR } from "@/lib/core/format";
import { ConfirmActionDialog, PaymentStatusBadge } from "@/components/kit/confirm-dialog";

interface AccountOption {
  id: string;
  code: string;
  name: string;
  account_type: string;
  current_balance: number;
}

interface PoCostSummaryOrder {
  id: string;
  po_number: string;
  order_date: string;
  status: string;
  target_qty: number;
  good_received_qty: number;
  estimated_cutting_cost: number;
  estimated_sewing_cost: number;
  production_vendors?: { name: string } | null;
  cutter_vendor?: { name: string } | null;
  cost_summary: {
    actual_cutting: number;
    actual_sewing: number;
    actual_other: number;
    total_actual_production_cost: number;
  };
}

interface CostEntry {
  id: string;
  production_order_id: string;
  cost_category: string;
  description: string;
  actual_amount: number;
  posted_status: string;
  billing_status?: string;
  created_at: string;
  production_orders?: {
    po_number: string;
    order_date?: string;
    target_qty?: number;
    good_received_qty?: number;
    status?: string;
  } | null;
  production_vendors?: { name: string } | null;
  accounts_payable?: {
    id: string;
    bill_code: string;
    status: string;
    total_amount?: number;
    paid_amount?: number;
  } | null;
}

interface ProcurementCost {
  id: string;
  procurement_no: string;
  purchase_date: string;
  supplier_name: string;
  invoice_no?: string | null;
  subtotal?: number;
  additional_cost?: number;
  total_amount: number;
  payment_status: "UNPAID" | "PARTIAL" | "PAID";
  notes: string | null;
  fabric_procurement_items?: Array<{
    id: string;
    fabric_name: string;
    color: string;
    unit: string;
    ordered_qty: number;
    received_qty: number;
  }>;
  accounts_payable?: {
    bill_code: string;
    status: string;
    total_amount?: number;
    paid_amount?: number;
  } | null;
}

type EditModalState =
  | {
      kind: "cost";
      item: CostEntry;
      step: "reason" | "form" | "verify";
      reason: string;
      actual_amount: string;
      description: string;
    }
  | {
      kind: "procurement";
      item: ProcurementCost;
      step: "reason" | "form" | "verify";
      reason: string;
      total_amount: string;
      supplier_name: string;
      payment_status: "UNPAID" | "PARTIAL" | "PAID";
      notes: string;
    };

export default function FinanceProductionCostsPage() {
  const [orders, setOrders] = useState<PoCostSummaryOrder[]>([]);
  const [costs, setCosts] = useState<CostEntry[]>([]);
  const [procurements, setProcurements] = useState<ProcurementCost[]>([]);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Switcher on top-right: "po" vs "fabric"
  const [inputMode, setInputMode] = useState<"po" | "fabric">("po");

  // Mode PO states
  const [selectedPoId, setSelectedPoId] = useState("");
  const [actualCutting, setActualCutting] = useState("");
  const [actualSewing, setActualSewing] = useState("");
  const [actualAdditional, setActualAdditional] = useState("");
  const [additionalDesc, setAdditionalDesc] = useState("");
  const [poPaymentMode, setPoPaymentMode] = useState<"UNPAID" | "PARTIAL" | "PAID">("UNPAID");
  const [poPaidAmount, setPoPaidAmount] = useState("");
  const [poAccountId, setPoAccountId] = useState("");

  // Mode Kain states
  const [selectedProcId, setSelectedProcId] = useState("");
  const [fabricActualCost, setFabricActualCost] = useState("");
  const [fabricAddCost, setFabricAddCost] = useState("");
  const [fabricNotes, setFabricNotes] = useState("");
  const [fabricPaymentMode, setFabricPaymentMode] = useState<"UNPAID" | "PARTIAL" | "PAID">("UNPAID");
  const [fabricPaidAmount, setFabricPaidAmount] = useState("");
  const [fabricAccountId, setFabricAccountId] = useState("");

  // Confirmation modal
  const [confirmMode, setConfirmMode] = useState<"po" | "fabric" | null>(null);

  const [editModal, setEditModal] = useState<EditModalState | null>(null);

  async function load() {
    const res = await fetch(`/api/finance/production-costs?search=${encodeURIComponent(search)}`);
    const json = await res.json();
    if (res.ok) {
      setOrders(json.orders ?? []);
      setCosts(json.costs ?? []);
      setProcurements(json.procurements ?? []);
      const accs: AccountOption[] = json.accounts ?? [];
      setAccounts(accs);
      if (accs.length > 0) {
        setPoAccountId((prev) => prev || accs[0].id);
        setFabricAccountId((prev) => prev || accs[0].id);
      }
    } else {
      setError(json.error ?? "Gagal memuat data biaya produksi");
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedOrder = orders.find((o) => o.id === selectedPoId) ?? null;
  const selectedProc = procurements.find((p) => p.id === selectedProcId) ?? null;

  const totalActualPo =
    (Number(actualCutting) || 0) +
    (Number(actualSewing) || 0) +
    (Number(actualAdditional) || 0);

  const totalActualFabric =
    (Number(fabricActualCost) || 0) + (Number(fabricAddCost) || 0);

  // Group History Biaya Production Order strictly by PO (excluding FABRIC)
  const groupedPoHistories = useMemo(() => {
    const map = new Map<
      string,
      {
        poId: string;
        poNumber: string;
        orderDate: string;
        vendorName: string;
        totalActual: number;
        cuttingTotal: number;
        sewingTotal: number;
        otherTotal: number;
        paymentStatus: string;
        billCode: string | null;
        entries: CostEntry[];
      }
    >();

    for (const c of costs) {
      if (c.cost_category === "FABRIC") continue;
      const key = c.production_order_id;
      const existing = map.get(key);
      const amt = c.posted_status === "REVERSED" ? 0 : Number(c.actual_amount || 0);
      const rawStatus = String(
        c.accounts_payable?.status ?? c.billing_status ?? "UNPAID"
      ).toUpperCase();

      if (!existing) {
        map.set(key, {
          poId: key,
          poNumber: c.production_orders?.po_number ?? "-",
          orderDate: c.production_orders?.order_date ?? c.created_at,
          vendorName: c.production_vendors?.name ?? "-",
          totalActual: amt,
          cuttingTotal: c.cost_category === "CUTTING" ? amt : 0,
          sewingTotal: c.cost_category === "SEWING" ? amt : 0,
          otherTotal: c.cost_category !== "CUTTING" && c.cost_category !== "SEWING" ? amt : 0,
          paymentStatus: rawStatus,
          billCode: c.accounts_payable?.bill_code ?? null,
          entries: [c],
        });
      } else {
        existing.entries.push(c);
        existing.totalActual += amt;
        if (c.cost_category === "CUTTING") existing.cuttingTotal += amt;
        else if (c.cost_category === "SEWING") existing.sewingTotal += amt;
        else existing.otherTotal += amt;
        if (!existing.billCode && c.accounts_payable?.bill_code) {
          existing.billCode = c.accounts_payable.bill_code;
        }
        // If any active entry is UNPAID or PARTIAL, reflect aggregate unpaid/partial status
        if (rawStatus === "UNPAID" && existing.paymentStatus === "PAID") {
          existing.paymentStatus = "PARTIAL";
        } else if (rawStatus === "PARTIAL" && existing.paymentStatus === "PAID") {
          existing.paymentStatus = "PARTIAL";
        }
      }
    }

    return Array.from(map.values());
  }, [costs]);

  function handleRequestSubmitPo(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    if (!selectedPoId) {
      setError("Pilih Production Order terlebih dahulu.");
      return;
    }
    if (totalActualPo <= 0) {
      setError("Isi minimal satu biaya aktual (Potong, Jahit, atau Tambahan) > 0.");
      return;
    }
    if (poPaymentMode !== "UNPAID" && !poAccountId) {
      setError("Pilih Akun Bank/Kas pembayaran terlebih dahulu.");
      return;
    }
    if (
      poPaymentMode === "PARTIAL" &&
      (Number(poPaidAmount) <= 0 || Number(poPaidAmount) >= totalActualPo)
    ) {
      setError("Nominal Setengah Bayar harus > 0 dan < Total Biaya Aktual.");
      return;
    }
    setConfirmMode("po");
  }

  function handleRequestSubmitFabric(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    if (!selectedProcId) {
      setError("Pilih Pembelian Kain (FP) terlebih dahulu.");
      return;
    }
    if (Number(fabricActualCost) <= 0) {
      setError("Biaya aktual kain harus > 0.");
      return;
    }
    if (fabricPaymentMode !== "UNPAID" && !fabricAccountId) {
      setError("Pilih Akun Bank/Kas pembayaran terlebih dahulu.");
      return;
    }
    if (
      fabricPaymentMode === "PARTIAL" &&
      (Number(fabricPaidAmount) <= 0 || Number(fabricPaidAmount) >= totalActualFabric)
    ) {
      setError("Nominal Setengah Bayar harus > 0 dan < Total Biaya Aktual Kain.");
      return;
    }
    setConfirmMode("fabric");
  }

  async function commitBundleSubmit() {
    if (!confirmMode) return;
    setSaving(true);
    setError(null);
    setMsg(null);

    if (confirmMode === "po") {
      const res = await fetch("/api/finance/production-costs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "po_actual_bundle",
          idempotency_key: `fin-cost-${selectedPoId}-${Date.now()}`,
          production_order_id: selectedPoId,
          actual_cutting: actualCutting !== "" ? Number(actualCutting) : undefined,
          actual_sewing: actualSewing !== "" ? Number(actualSewing) : undefined,
          actual_additional: actualAdditional !== "" ? Number(actualAdditional) : undefined,
          additional_description: additionalDesc || null,
          payment_mode: poPaymentMode,
          paid_amount: poPaymentMode === "PARTIAL" ? Number(poPaidAmount || 0) : undefined,
          account_id: poPaymentMode !== "UNPAID" ? poAccountId : null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      setSaving(false);
      setConfirmMode(null);
      if (!res.ok) {
        setError(json.error ?? "Gagal menyimpan biaya produksi");
        return;
      }
      setSelectedPoId("");
      setActualCutting("");
      setActualSewing("");
      setActualAdditional("");
      setAdditionalDesc("");
      setPoPaidAmount("");
      setMsg("Biaya aktual Production Order & status pembayaran berhasil dicatat.");
      await load();
      return;
    }

    const res = await fetch("/api/finance/production-costs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "fabric_actual",
        idempotency_key: `fin-fab-${selectedProcId}-${Date.now()}`,
        procurement_id: selectedProcId,
        actual_fabric_cost: Number(fabricActualCost),
        actual_additional_cost: Number(fabricAddCost || 0),
        additional_description: fabricNotes || null,
        payment_mode: fabricPaymentMode,
        paid_amount: fabricPaymentMode === "PARTIAL" ? Number(fabricPaidAmount || 0) : undefined,
        account_id: fabricPaymentMode !== "UNPAID" ? fabricAccountId : null,
      }),
    });
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    setConfirmMode(null);
    if (!res.ok) {
      setError(json.error ?? "Gagal menyimpan biaya aktual pembelian kain");
      return;
    }
    setSelectedProcId("");
    setFabricActualCost("");
    setFabricAddCost("");
    setFabricNotes("");
    setFabricPaidAmount("");
    setMsg("Biaya aktual Pembelian Kain berhasil dicatat & disinkronkan ke Finance.");
    await load();
  }

  function startEditCost(c: CostEntry) {
    setEditModal({
      kind: "cost",
      item: c,
      step: "reason",
      reason: "",
      actual_amount: String(c.actual_amount),
      description: c.description,
    });
  }

  function startEditProcurement(p: ProcurementCost) {
    setEditModal({
      kind: "procurement",
      item: p,
      step: "reason",
      reason: "",
      total_amount: String(p.total_amount),
      supplier_name: p.supplier_name,
      payment_status: p.payment_status,
      notes: p.notes ?? "",
    });
  }

  async function commitEdit() {
    if (!editModal) return;
    setError(null);
    setMsg(null);
    setSaving(true);
    const payload =
      editModal.kind === "cost"
        ? {
            action: "edit_cost",
            id: editModal.item.id,
            actual_amount: Number(editModal.actual_amount),
            description: editModal.description,
            reason: editModal.reason,
          }
        : {
            action: "edit_procurement",
            id: editModal.item.id,
            total_amount: Number(editModal.total_amount),
            supplier_name: editModal.supplier_name,
            payment_status: editModal.payment_status,
            notes: editModal.notes || null,
            reason: editModal.reason,
          };

    const res = await fetch("/api/finance/production-costs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError(json.error ?? "Gagal menyimpan perubahan");
      return;
    }
    setEditModal(null);
    setMsg("Perubahan detail berhasil disimpan & dicatat ke Audit Log.");
    await load();
  }

  return (
    <div className="space-y-6">
      {/* Header + Top-Right Switcher: Production Order vs Input Biaya Aktual Kain */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          title="Production Costs"
          description="Input biaya aktual Production Order (potong, jahit, tambahan) serta biaya aktual pembelian kain."
        />
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-xl border border-border bg-muted/40 p-1 text-xs">
            <button
              type="button"
              onClick={() => setInputMode("po")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-colors ${
                inputMode === "po"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              Production Order
            </button>
            <button
              type="button"
              onClick={() => setInputMode("fabric")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-colors ${
                inputMode === "fabric"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Biaya Aktual Kain
            </button>
          </div>
          <Link href="/finance/payables">
            <Button variant="outline" size="sm">
              Buka AP
            </Button>
          </Link>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-600">
          {error}
        </div>
      )}
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-700">
          {msg}
        </div>
      )}

      {/* MODE 1: INPUT BIAYA AKTUAL PER PRODUCTION ORDER */}
      {inputMode === "po" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Input Biaya Aktual per Production Order
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleRequestSubmitPo} className="space-y-4 text-xs">
              {/* Row 1: Pilihan PO full width when empty; 2-col layout with Total Biaya Estimasi vs Total Aktual when PO chosen */}
              {!selectedOrder ? (
                <div>
                  <label className="block font-medium text-muted-foreground mb-1">
                    Pilih Production Order *
                  </label>
                  <select
                    required
                    value={selectedPoId}
                    onChange={(e) => setSelectedPoId(e.target.value)}
                    className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm"
                  >
                    <option value="">-- Pilih Production Order untuk mengisi biaya aktual --</option>
                    {orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.po_number} · {o.target_qty} pcs · {formatDate(o.order_date)} · Vendor:{" "}
                        {o.production_vendors?.name ?? "-"}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block font-medium text-muted-foreground">
                        Pilihan Production Order *
                      </label>
                      <select
                        required
                        value={selectedPoId}
                        onChange={(e) => setSelectedPoId(e.target.value)}
                        className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm"
                      >
                        <option value="">-- Pilih Production Order --</option>
                        {orders.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.po_number} · {o.target_qty} pcs ({formatDate(o.order_date)})
                          </option>
                        ))}
                      </select>
                      <p className="text-muted-foreground text-[11px]">
                        Pemotong: {selectedOrder.cutter_vendor?.name ?? "-"} · CMT:{" "}
                        {selectedOrder.production_vendors?.name ?? "-"} · Estimasi Total:{" "}
                        <strong className="text-foreground">
                          {formatIDR(
                            selectedOrder.estimated_cutting_cost +
                              selectedOrder.estimated_sewing_cost
                          )}
                        </strong>
                      </p>
                    </div>

                    <div className="p-3 rounded-xl border border-primary/30 bg-primary/5 flex flex-col justify-center">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Total Biaya (Aktual)
                      </span>
                      <span className="text-2xl font-bold tabular-nums text-foreground mt-0.5">
                        {formatIDR(totalActualPo)}
                      </span>
                    </div>
                  </div>

                  {/* Row 2: Est Potong | Akt Potong */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center p-3 rounded-xl border border-border bg-muted/20">
                    <div>
                      <p className="text-muted-foreground">Estimasi Biaya Potong</p>
                      <p className="text-base font-bold tabular-nums text-foreground mt-0.5">
                        {formatIDR(selectedOrder.estimated_cutting_cost)}
                      </p>
                    </div>
                    <div>
                      <label className="block text-muted-foreground mb-1">
                        Aktual Biaya Potong (Rp)
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="Masukkan biaya aktual pemotongan"
                        value={actualCutting}
                        onChange={(e) => setActualCutting(e.target.value)}
                        className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm"
                      />
                    </div>
                  </div>

                  {/* Row 3: Est Jahit | Akt Jahit */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center p-3 rounded-xl border border-border bg-muted/20">
                    <div>
                      <p className="text-muted-foreground">Estimasi Biaya Jahit / CMT</p>
                      <p className="text-base font-bold tabular-nums text-foreground mt-0.5">
                        {formatIDR(selectedOrder.estimated_sewing_cost)}
                      </p>
                    </div>
                    <div>
                      <label className="block text-muted-foreground mb-1">
                        Aktual Biaya Jahit / Produksi (Rp)
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="Masukkan biaya aktual jahit / produksi"
                        value={actualSewing}
                        onChange={(e) => setActualSewing(e.target.value)}
                        className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm"
                      />
                    </div>
                  </div>

                  {/* Row 4: Keterangan Tambahan | Nominal Tambahan */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center p-3 rounded-xl border border-border bg-muted/20">
                    <div>
                      <label className="block text-muted-foreground mb-1">
                        Keterangan Tambahan
                      </label>
                      <input
                        placeholder="Contoh: Ongkir ekspedisi / packing tambahan"
                        value={additionalDesc}
                        onChange={(e) => setAdditionalDesc(e.target.value)}
                        className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-muted-foreground mb-1">
                        Biaya Tambahan / Logistik (Rp)
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="Masukkan biaya tambahan / logistik"
                        value={actualAdditional}
                        onChange={(e) => setActualAdditional(e.target.value)}
                        className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm"
                      />
                    </div>
                  </div>

                  {/* Row 5: Switcher (Unpaid AP / Setengah Bayar / Langsung Bayar) + Pilihan Bank | Selesai */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end p-3 rounded-xl border border-border bg-card">
                    <div className="md:col-span-5">
                      <label className="block text-muted-foreground mb-1 font-medium">
                        Metode Pembayaran
                      </label>
                      <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted/40 p-1">
                        {[
                          { id: "UNPAID" as const, label: "Hutang (AP)" },
                          { id: "PARTIAL" as const, label: "Setengah Bayar" },
                          { id: "PAID" as const, label: "Langsung Bayar" },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setPoPaymentMode(opt.id)}
                            className={`h-8 rounded-md text-[11px] font-medium transition-colors px-2 ${
                              poPaymentMode === opt.id
                                ? "bg-primary text-primary-foreground shadow-xs"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {poPaymentMode !== "UNPAID" ? (
                      <div className="md:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-muted-foreground mb-1 font-medium">
                            Pilihan Bank / Kas *
                          </label>
                          <select
                            required
                            value={poAccountId}
                            onChange={(e) => setPoAccountId(e.target.value)}
                            className="w-full h-10 rounded-lg border border-border bg-background px-2.5 text-xs"
                          >
                            {accounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name} ({formatIDR(a.current_balance)})
                              </option>
                            ))}
                          </select>
                        </div>
                        {poPaymentMode === "PARTIAL" && (
                          <div>
                            <label className="block text-muted-foreground mb-1 font-medium">
                              Nominal DP / Dibayar (Rp) *
                            </label>
                            <input
                              type="number"
                              required
                              min="1"
                              max={Math.max(1, totalActualPo - 1)}
                              placeholder="Nominal dibayar"
                              value={poPaidAmount}
                              onChange={(e) => setPoPaidAmount(e.target.value)}
                              className="w-full h-10 rounded-lg border border-border bg-background px-2.5 text-xs"
                            />
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="md:col-span-5 text-muted-foreground flex items-center h-10">
                        Tagihan sebesar {formatIDR(totalActualPo)} akan masuk ke Accounts Payable (UNPAID).
                      </div>
                    )}

                    <div className="md:col-span-2 flex justify-end">
                      <Button type="submit" disabled={saving} className="w-full h-10">
                        {saving ? "Menyimpan..." : "Selesai & Simpan"}
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </form>
          </CardContent>
        </Card>
      )}

      {/* MODE 2: INPUT BIAYA AKTUAL UNTUK KAIN */}
      {inputMode === "fabric" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Input Biaya Aktual Pembelian Kain
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleRequestSubmitFabric} className="space-y-4 text-xs">
              {!selectedProc ? (
                <div>
                  <label className="block font-medium text-muted-foreground mb-1">
                    Pilih Pembelian Kain (Procurement) *
                  </label>
                  <select
                    required
                    value={selectedProcId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedProcId(id);
                      const match = procurements.find((p) => p.id === id);
                      if (match) {
                        setFabricActualCost(match.subtotal ? String(match.subtotal) : "");
                        setFabricAddCost(match.additional_cost ? String(match.additional_cost) : "");
                        setFabricNotes(match.notes ?? "");
                      }
                    }}
                    className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm"
                  >
                    <option value="">-- Pilih Pembelian Kain untuk isi biaya aktual & pembayaran --</option>
                    {procurements.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.procurement_no} · {p.supplier_name} · {formatDate(p.purchase_date)} · Status:{" "}
                        {p.payment_status} ({formatIDR(p.total_amount)})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block font-medium text-muted-foreground">
                        Pilihan Pembelian Kain *
                      </label>
                      <select
                        required
                        value={selectedProcId}
                        onChange={(e) => setSelectedProcId(e.target.value)}
                        className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm"
                      >
                        <option value="">-- Pilih Pembelian Kain --</option>
                        {procurements.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.procurement_no} · {p.supplier_name} ({formatDate(p.purchase_date)})
                          </option>
                        ))}
                      </select>
                      <p className="text-muted-foreground text-[11px]">
                        Item:{" "}
                        {(selectedProc.fabric_procurement_items ?? [])
                          .map((it) => `${it.fabric_name} (${it.color}) ${it.ordered_qty} ${it.unit}`)
                          .join(", ") || "-"}
                      </p>
                    </div>

                    <div className="p-3 rounded-xl border border-primary/30 bg-primary/5 flex flex-col justify-center">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Total Biaya Kain (Aktual)
                      </span>
                      <span className="text-2xl font-bold tabular-nums text-foreground mt-0.5">
                        {formatIDR(totalActualFabric)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3 rounded-xl border border-border bg-muted/20">
                    <div>
                      <label className="block text-muted-foreground mb-1">
                        Biaya Kain Aktual (Rp) *
                      </label>
                      <input
                        type="number"
                        required
                        min="1"
                        placeholder="Total harga kain aktual"
                        value={fabricActualCost}
                        onChange={(e) => setFabricActualCost(e.target.value)}
                        className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-muted-foreground mb-1">
                        Biaya Tambahan / Ongkir (Rp)
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="Ongkir / biaya lain (opsional)"
                        value={fabricAddCost}
                        onChange={(e) => setFabricAddCost(e.target.value)}
                        className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-muted-foreground mb-1">
                        Keterangan / No. Nota
                      </label>
                      <input
                        placeholder="Catatan pembelian kain"
                        value={fabricNotes}
                        onChange={(e) => setFabricNotes(e.target.value)}
                        className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end p-3 rounded-xl border border-border bg-card">
                    <div className="md:col-span-5">
                      <label className="block text-muted-foreground mb-1 font-medium">
                        Metode Pembayaran
                      </label>
                      <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted/40 p-1">
                        {[
                          { id: "UNPAID" as const, label: "Hutang (AP)" },
                          { id: "PARTIAL" as const, label: "Setengah Bayar" },
                          { id: "PAID" as const, label: "Langsung Bayar" },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setFabricPaymentMode(opt.id)}
                            className={`h-8 rounded-md text-[11px] font-medium transition-colors px-2 ${
                              fabricPaymentMode === opt.id
                                ? "bg-primary text-primary-foreground shadow-xs"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {fabricPaymentMode !== "UNPAID" ? (
                      <div className="md:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-muted-foreground mb-1 font-medium">
                            Pilihan Bank / Kas *
                          </label>
                          <select
                            required
                            value={fabricAccountId}
                            onChange={(e) => setFabricAccountId(e.target.value)}
                            className="w-full h-10 rounded-lg border border-border bg-background px-2.5 text-xs"
                          >
                            {accounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name} ({formatIDR(a.current_balance)})
                              </option>
                            ))}
                          </select>
                        </div>
                        {fabricPaymentMode === "PARTIAL" && (
                          <div>
                            <label className="block text-muted-foreground mb-1 font-medium">
                              Nominal DP / Dibayar (Rp) *
                            </label>
                            <input
                              type="number"
                              required
                              min="1"
                              max={Math.max(1, totalActualFabric - 1)}
                              placeholder="Nominal dibayar"
                              value={fabricPaidAmount}
                              onChange={(e) => setFabricPaidAmount(e.target.value)}
                              className="w-full h-10 rounded-lg border border-border bg-background px-2.5 text-xs"
                            />
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="md:col-span-5 text-muted-foreground flex items-center h-10">
                        Tagihan kain {formatIDR(totalActualFabric)} dicatat sebagai Accounts Payable (UNPAID).
                      </div>
                    )}

                    <div className="md:col-span-2 flex justify-end">
                      <Button type="submit" disabled={saving} className="w-full h-10">
                        {saving ? "Menyimpan..." : "Selesai & Simpan"}
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </form>
          </CardContent>
        </Card>
      )}

      {/* Search Bar for Histories */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 max-w-sm">
          <Search className="h-4 w-4 text-muted-foreground absolute left-2.5 top-2.5" />
          <input
            placeholder="Cari PO, No. Kain, atau supplier..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") load();
            }}
            className="h-9 pl-8 pr-3 rounded-lg border border-border bg-card text-xs w-full"
          />
        </div>
        <Button size="sm" variant="outline" onClick={load}>
          Cari
        </Button>
      </div>

      {/* Two History Sections: 1. Pembelian Kain & 2. Production Order Grouped by PO */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* HISTORY 1: PEMBELIAN KAIN */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              History Pembelian Kain ({procurements.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 max-h-[540px] overflow-y-auto text-xs">
            {procurements.length === 0 ? (
              <p className="text-muted-foreground text-center py-6">
                Belum ada history pembelian kain.
              </p>
            ) : (
              procurements.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-border bg-muted/20 flex flex-nowrap items-stretch overflow-hidden"
                >
                  {/* Left: wrap-safe metadata & long descriptions */}
                  <div className="flex-1 min-w-0 p-3 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-bold text-foreground">
                        {p.procurement_no}
                      </span>
                      <PaymentStatusBadge status={p.accounts_payable?.status ?? p.payment_status} />
                    </div>
                    <p className="text-muted-foreground break-words">
                      {p.supplier_name} · {formatDate(p.purchase_date)}
                      {p.accounts_payable?.bill_code && ` · ${p.accounts_payable.bill_code}`}
                    </p>
                    {p.notes && (
                      <p className="text-[11px] text-muted-foreground break-words">
                        {p.notes}
                      </p>
                    )}
                  </div>

                  {/* Right: fixed inner column for Nominal + compact "Edit" button */}
                  <div className="shrink-0 w-36 sm:w-40 px-3 py-2.5 border-l border-border/70 bg-background/50 flex flex-col items-end justify-center gap-1.5 whitespace-nowrap">
                    <span className="font-bold font-mono text-sm tabular-nums text-foreground whitespace-nowrap">
                      {formatIDR(p.total_amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => startEditProcurement(p)}
                      className="px-2 py-0.5 rounded border border-border bg-card text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                    >
                      Edit
                    </button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* HISTORY 2: BIAYA PRODUCTION ORDER DIVIDED BY PO (EXCLUDING FABRIC) */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              History Biaya Production Order ({groupedPoHistories.length} PO)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 max-h-[540px] overflow-y-auto text-xs">
            {groupedPoHistories.length === 0 ? (
              <p className="text-muted-foreground text-center py-6">
                Belum ada history biaya Production Order.
              </p>
            ) : (
              groupedPoHistories.map((grp) => (
                <div
                  key={grp.poId}
                  className="rounded-xl border border-border bg-muted/20 overflow-hidden"
                >
                  {/* Top PO summary row with fixed inner nominal column */}
                  <div className="flex flex-nowrap items-stretch border-b border-border/60">
                    <div className="flex-1 min-w-0 p-3 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-bold text-sm text-foreground">
                          {grp.poNumber}
                        </span>
                        <PaymentStatusBadge status={grp.paymentStatus} />
                      </div>
                      <p className="text-muted-foreground break-words">
                        Vendor: {grp.vendorName} · {formatDate(grp.orderDate)}
                        {grp.billCode ? ` · ${grp.billCode}` : ""}
                      </p>
                      <div className="flex flex-wrap gap-2 pt-0.5 text-[11px] text-muted-foreground">
                        <span>Potong: <strong className="text-foreground">{formatIDR(grp.cuttingTotal)}</strong></span>
                        <span>Jahit: <strong className="text-foreground">{formatIDR(grp.sewingTotal)}</strong></span>
                        {grp.otherTotal > 0 && (
                          <span>Lain: <strong className="text-foreground">{formatIDR(grp.otherTotal)}</strong></span>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 w-36 sm:w-40 px-3 py-2.5 border-l border-border/70 bg-background/60 flex flex-col items-end justify-center whitespace-nowrap">
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        Total PO
                      </span>
                      <span className="font-bold font-mono text-sm tabular-nums text-foreground whitespace-nowrap">
                        {formatIDR(grp.totalActual)}
                      </span>
                    </div>
                  </div>

                  {/* Individual lines inside this PO with nested nominal column & tiny Edit button */}
                  <div className="divide-y divide-border/50 bg-background/30">
                    {grp.entries.map((c) => (
                      <div key={c.id} className="flex flex-nowrap items-stretch">
                        <div className="flex-1 min-w-0 px-3 py-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline" className="text-[10px]">
                              {c.cost_category}
                            </Badge>
                            {c.posted_status === "REVERSED" && (
                              <Badge variant="destructive" className="text-[10px]">
                                REVERSED
                              </Badge>
                            )}
                            <span className="text-[11px] text-muted-foreground">
                              {formatDate(c.created_at)}
                            </span>
                          </div>
                          <p className="text-foreground/90 mt-0.5 break-words">
                            {c.description}
                          </p>
                        </div>
                        <div className="shrink-0 w-36 sm:w-40 px-3 py-2 border-l border-border/60 flex items-center justify-between gap-2 whitespace-nowrap">
                          <span className="font-semibold font-mono tabular-nums text-foreground whitespace-nowrap">
                            {formatIDR(c.actual_amount)}
                          </span>
                          {c.posted_status !== "REVERSED" && (
                            <button
                              type="button"
                              onClick={() => startEditCost(c)}
                              className="px-2 py-0.5 rounded border border-border bg-card text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                            >
                              Edit
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Confirm Submit Are You Sure Dialog */}
      <ConfirmActionDialog
        open={Boolean(confirmMode)}
        title={
          confirmMode === "fabric"
            ? "Konfirmasi Simpan Biaya Aktual Kain"
            : "Konfirmasi Simpan Biaya Aktual PO"
        }
        description="Pastikan nominal biaya aktual dan metode pembayaran sudah benar sebelum diposting ke Finance & Accounting."
        details={
          confirmMode === "po"
            ? [
                `PO: ${selectedOrder?.po_number ?? "-"}`,
                `Total Aktual: ${formatIDR(totalActualPo)}`,
                `Pembayaran: ${poPaymentMode}${poPaymentMode === "PARTIAL" ? ` (${formatIDR(poPaidAmount)})` : ""}`,
              ]
            : confirmMode === "fabric"
            ? [
                `Procurement: ${selectedProc?.procurement_no ?? "-"} (${selectedProc?.supplier_name ?? "-"})`,
                `Total Aktual Kain: ${formatIDR(totalActualFabric)}`,
                `Pembayaran: ${fabricPaymentMode}${fabricPaymentMode === "PARTIAL" ? ` (${formatIDR(fabricPaidAmount)})` : ""}`,
              ]
            : undefined
        }
        loading={saving}
        onConfirm={commitBundleSubmit}
        onCancel={() => setConfirmMode(null)}
      />

      {/* 3-Step Edit Modal: 1. Alasan -> 2. Edit -> 3. Verifikasi Yakin */}
      {editModal && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-card text-card-foreground rounded-2xl border border-border shadow-xl w-full max-w-md p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-semibold">
                {editModal.kind === "cost"
                  ? `Edit Biaya PO (${editModal.item.production_orders?.po_number ?? "-"})`
                  : `Edit Pembelian Kain (${editModal.item.procurement_no})`}
              </h3>
              <button type="button" onClick={() => setEditModal(null)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>

            {editModal.step === "reason" && (
              <div className="space-y-3">
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2 text-amber-800 dark:text-amber-200">
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>Wajib masukkan alasan sebelum mengedit detail riwayat biaya.</span>
                </div>
                <div>
                  <label className="block font-medium text-muted-foreground mb-1">
                    Alasan Edit *
                  </label>
                  <textarea
                    required
                    placeholder="Jelaskan alasan perubahan detail transaksi ini..."
                    value={editModal.reason}
                    onChange={(e) => setEditModal({ ...editModal, reason: e.target.value })}
                    className="w-full rounded-lg border border-border bg-background p-2.5 min-h-[70px] text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setEditModal(null)}>
                    Batal
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={editModal.reason.trim().length < 3}
                    onClick={() => setEditModal({ ...editModal, step: "form" })}
                  >
                    Lanjut Edit
                  </Button>
                </div>
              </div>
            )}

            {editModal.step === "form" && editModal.kind === "cost" && (
              <div className="space-y-3">
                <div>
                  <label className="block font-medium text-muted-foreground mb-1">Deskripsi</label>
                  <input
                    value={editModal.description}
                    onChange={(e) => setEditModal({ ...editModal, description: e.target.value })}
                    className="w-full h-9 rounded-lg border border-border bg-background px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-medium text-muted-foreground mb-1">
                    Nominal Biaya Aktual (Rp)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editModal.actual_amount}
                    onChange={(e) => setEditModal({ ...editModal, actual_amount: e.target.value })}
                    className="w-full h-9 rounded-lg border border-border bg-background px-3 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditModal({ ...editModal, step: "reason" })}
                  >
                    Kembali
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setEditModal({ ...editModal, step: "verify" })}
                  >
                    Simpan Perubahan
                  </Button>
                </div>
              </div>
            )}

            {editModal.step === "form" && editModal.kind === "procurement" && (
              <div className="space-y-3">
                <div>
                  <label className="block font-medium text-muted-foreground mb-1">Supplier</label>
                  <input
                    value={editModal.supplier_name}
                    onChange={(e) => setEditModal({ ...editModal, supplier_name: e.target.value })}
                    className="w-full h-9 rounded-lg border border-border bg-background px-3 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-medium text-muted-foreground mb-1">
                      Total Biaya (Rp)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={editModal.total_amount}
                      onChange={(e) => setEditModal({ ...editModal, total_amount: e.target.value })}
                      className="w-full h-9 rounded-lg border border-border bg-background px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-muted-foreground mb-1">
                      Status Pembayaran
                    </label>
                    <select
                      value={editModal.payment_status}
                      onChange={(e) =>
                        setEditModal({
                          ...editModal,
                          payment_status: e.target.value as "UNPAID" | "PARTIAL" | "PAID",
                        })
                      }
                      className="w-full h-9 rounded-lg border border-border bg-background px-2 text-sm"
                    >
                      <option value="UNPAID">UNPAID</option>
                      <option value="PARTIAL">PARTIAL</option>
                      <option value="PAID">PAID</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-muted-foreground mb-1">Catatan</label>
                  <input
                    value={editModal.notes}
                    onChange={(e) => setEditModal({ ...editModal, notes: e.target.value })}
                    className="w-full h-9 rounded-lg border border-border bg-background px-3 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditModal({ ...editModal, step: "reason" })}
                  >
                    Kembali
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setEditModal({ ...editModal, step: "verify" })}
                  >
                    Simpan Perubahan
                  </Button>
                </div>
              </div>
            )}

            {editModal.step === "verify" && (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
                  <p className="font-semibold text-sm flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    Apakah Anda yakin dengan editan ini? (Are you sure?)
                  </p>
                  <p className="text-muted-foreground">
                    Alasan: <strong className="text-foreground">{editModal.reason}</strong>
                  </p>
                  {editModal.kind === "cost" ? (
                    <p className="text-muted-foreground">
                      Nominal: {formatIDR(editModal.item.actual_amount)} →{" "}
                      <strong className="text-foreground">
                        {formatIDR(editModal.actual_amount)}
                      </strong>
                    </p>
                  ) : (
                    <p className="text-muted-foreground">
                      Total: {formatIDR(editModal.item.total_amount)} →{" "}
                      <strong className="text-foreground">
                        {formatIDR(editModal.total_amount)}
                      </strong>
                    </p>
                  )}
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditModal({ ...editModal, step: "form" })}
                  >
                    Ubah Lagi
                  </Button>
                  <Button type="button" size="sm" disabled={saving} onClick={commitEdit}>
                    {saving ? "Menyimpan..." : "Ya, Yakin & Simpan"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
