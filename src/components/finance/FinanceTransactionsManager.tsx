"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  EyeOff,
  Filter,
  Lock,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { formatDate, formatIDR } from "@/lib/core/format";
import {
  ConfirmActionDialog,
  DateInputDDMMYY,
  PaymentStatusBadge,
} from "@/components/kit/confirm-dialog";

interface AccountOption {
  id: string;
  code: string;
  name: string;
  current_balance?: number;
}

interface TransactionRow {
  id: string;
  transaction_code: string;
  type: string;
  category: string;
  amount: number;
  transaction_date: string;
  counterparty_name: string | null;
  description: string | null;
  attachment_name: string | null;
  approval_status: "pending" | "approved" | "rejected";
  is_censored?: boolean;
  account?: { name: string; code: string } | null;
  dest?: { name: string; code: string } | null;
}

type SortKey =
  | "transaction_date"
  | "transaction_code"
  | "type"
  | "account"
  | "counterparty"
  | "amount"
  | "approval_status";

const TX_TYPE_LABELS: Record<string, string> = {
  income: "Income",
  expense: "Expense",
  transfer: "Transfer Akun",
  refund: "Refund",
  capital_injection: "Tambah Modal",
  prive: "Prive",
  supplier_payment: "Bayar Hutang (AP)",
  customer_receipt: "Terima Piutang (AR)",
  reconciliation: "Rekonsiliasi",
};

function resolveTransactionLink(tx: TransactionRow, hasPayrollAccess: boolean): string | null {
  const code = (tx.transaction_code ?? "").toUpperCase();
  const att = tx.attachment_name ?? "";
  if (att.startsWith("payroll_period:") || tx.category.toLowerCase() === "payroll" || code.startsWith("PAY")) {
    return hasPayrollAccess ? "/payroll/payouts" : null;
  }
  if (att.startsWith("production_cost:") || code.startsWith("PRD-COST")) {
    return "/finance/production-costs";
  }
  if (att.startsWith("reconciliation:") || tx.type === "reconciliation" || code.startsWith("REC-")) {
    return "/finance/cash-bank";
  }
  if (code.startsWith("AP-") || tx.type === "supplier_payment") {
    return "/finance/payables";
  }
  if (code.startsWith("AR-") || tx.type === "customer_receipt") {
    return "/finance/receivables";
  }
  return null;
}

function getNominalColorClass(tx: TransactionRow): string {
  if (tx.is_censored) return "text-muted-foreground";
  if (tx.type === "income" || tx.type === "customer_receipt" || tx.type === "capital_injection") {
    return "text-emerald-600 dark:text-emerald-400";
  }
  if (tx.type === "expense" || tx.type === "refund" || tx.type === "supplier_payment" || tx.type === "prive") {
    return "text-rose-600 dark:text-rose-400";
  }
  if (tx.type === "reconciliation") {
    return tx.description?.includes("(+)") ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400";
  }
  return "text-foreground";
}

export function FinanceTransactionsManager({
  transactions,
  accounts,
  canWrite,
  canApprove,
  hasPayrollAccess = false,
  canManagePrive = false,
  canViewSensitive = false,
  migrationReady,
  initialFilters = {},
}: {
  transactions: TransactionRow[];
  accounts: AccountOption[];
  canWrite: boolean;
  canApprove: boolean;
  hasPayrollAccess?: boolean;
  canManagePrive?: boolean;
  canViewSensitive?: boolean;
  migrationReady: boolean;
  initialFilters?: {
    type?: string;
    accountId?: string;
    status?: string;
    dateFrom?: string;
    dateTo?: string;
    search?: string;
  };
}) {
  const router = useRouter();
  const [showForm, setShowForm] = useState(false);
  const [type, setType] = useState("expense");
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [destId, setDestId] = useState("");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [counterparty, setCounterparty] = useState("");
  const [description, setDescription] = useState("");
  const [attachmentName, setAttachmentName] = useState("");
  const [censorTx, setCensorTx] = useState(false);
  const [autoApprove, setAutoApprove] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [pendingApproval, setPendingApproval] = useState<{
    tx: TransactionRow;
    action: "approve" | "reject";
  } | null>(null);

  // Filter states
  const [fType, setFType] = useState(initialFilters.type ?? "ALL");
  const [fAccountId, setFAccountId] = useState(initialFilters.accountId ?? "ALL");
  const [fStatus, setFStatus] = useState(initialFilters.status ?? "ALL");
  const [fDateFrom, setFDateFrom] = useState(initialFilters.dateFrom ?? "");
  const [fDateTo, setFDateTo] = useState(initialFilters.dateTo ?? "");
  const [fSearch, setFSearch] = useState(initialFilters.search ?? "");

  const [sortKey, setSortKey] = useState<SortKey>("transaction_date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [lastClickRef, setLastClickRef] = useState<{ id: string; at: number } | null>(null);

  function applyFiltersToUrl(overrides?: Partial<{
    type: string;
    accountId: string;
    status: string;
    dateFrom: string;
    dateTo: string;
    search: string;
  }>) {
    const next = {
      type: overrides?.type ?? fType,
      accountId: overrides?.accountId ?? fAccountId,
      status: overrides?.status ?? fStatus,
      dateFrom: overrides?.dateFrom ?? fDateFrom,
      dateTo: overrides?.dateTo ?? fDateTo,
      search: overrides?.search ?? fSearch,
    };
    const params = new URLSearchParams();
    if (next.type && next.type !== "ALL") params.set("type", next.type);
    if (next.accountId && next.accountId !== "ALL") params.set("accountId", next.accountId);
    if (next.status && next.status !== "ALL") params.set("status", next.status);
    if (next.dateFrom) params.set("dateFrom", next.dateFrom);
    if (next.dateTo) params.set("dateTo", next.dateTo);
    if (next.search.trim()) params.set("search", next.search.trim());
    const qs = params.toString();
    router.push(qs ? `/finance/transactions?${qs}` : "/finance/transactions");
  }

  function resetFilters() {
    setFType("ALL");
    setFAccountId("ALL");
    setFStatus("ALL");
    setFDateFrom("");
    setFDateTo("");
    setFSearch("");
    router.push("/finance/transactions");
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "transaction_date" || key === "amount" ? "desc" : "asc");
    }
  }

  function SortIcon({ col }: { col: SortKey }) {
    if (sortKey !== col) return <ArrowUpDown className="h-3 w-3 opacity-50" />;
    return sortDir === "asc" ? (
      <ArrowUp className="h-3 w-3 text-primary" />
    ) : (
      <ArrowDown className="h-3 w-3 text-primary" />
    );
  }

  const sortedTransactions = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    return [...transactions].sort((a, b) => {
      if (sortKey === "transaction_date") {
        return a.transaction_date.localeCompare(b.transaction_date) * dir;
      }
      if (sortKey === "transaction_code") {
        return a.transaction_code.localeCompare(b.transaction_code) * dir;
      }
      if (sortKey === "amount") {
        return (Number(a.amount) - Number(b.amount)) * dir;
      }
      if (sortKey === "account") {
        return (a.account?.name ?? "").localeCompare(b.account?.name ?? "") * dir;
      }
      if (sortKey === "counterparty") {
        return (a.counterparty_name ?? "").localeCompare(b.counterparty_name ?? "") * dir;
      }
      if (sortKey === "type") {
        return a.type.localeCompare(b.type) * dir;
      }
      return a.approval_status.localeCompare(b.approval_status) * dir;
    });
  }, [transactions, sortKey, sortDir]);

  function handleCodeClick(tx: TransactionRow) {
    const now = Date.now();
    if (lastClickRef && lastClickRef.id === tx.id && now - lastClickRef.at < 450) {
      const target = resolveTransactionLink(tx, hasPayrollAccess);
      setLastClickRef(null);
      if (target) {
        router.push(target);
      }
      return;
    }
    setLastClickRef({ id: tx.id, at: now });
  }

  function handleRequestSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!accountId) {
      setError("Pilih akun kas/bank terlebih dahulu.");
      return;
    }
    if (type === "transfer" && (!destId || destId === accountId)) {
      setError("Transfer antar kas/bank wajib memilih akun tujuan yang berbeda.");
      return;
    }
    if (!Number(amount) || Number(amount) <= 0) {
      setError("Nominal harus lebih besar dari 0.");
      return;
    }
    setConfirmSaveOpen(true);
  }

  async function commitSaveTransaction() {
    setSaving(true);
    setError(null);
    const effectiveCategory =
      type === "transfer"
        ? category.trim() || "Transfer Akun"
        : type === "prive"
        ? category.trim() || "Prive"
        : type === "capital_injection"
        ? category.trim() || "Tambah Modal"
        : category.trim();

    const res = await fetch("/api/finance/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        idempotency_key: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type,
        account_id: accountId,
        destination_account_id: type === "transfer" ? destId || null : null,
        category: effectiveCategory || "Operasional",
        amount: Number(amount),
        transaction_date: date,
        counterparty_name: counterparty || null,
        description: description || null,
        attachment_name: attachmentName || null,
        is_censored: type === "prive" || censorTx,
        auto_approve: canApprove && autoApprove,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    setConfirmSaveOpen(false);
    if (!res.ok) {
      setError(data.error ?? "Gagal menyimpan transaksi");
      return;
    }
    setShowForm(false);
    setCategory("");
    setAmount("");
    setCounterparty("");
    setDescription("");
    setAttachmentName("");
    setCensorTx(false);
    router.refresh();
  }

  async function commitApproval() {
    if (!pendingApproval) return;
    setSaving(true);
    setError(null);
    const res = await fetch("/api/finance/transactions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: pendingApproval.tx.id,
        action: pendingApproval.action,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    setPendingApproval(null);
    if (!res.ok) {
      setError(data.error ?? "Gagal memperbarui status transaksi");
      return;
    }
    router.refresh();
  }

  const selectedSourceAcc = accounts.find((a) => a.id === accountId);

  return (
    <div className="space-y-5">
      {/* Header: keep Catat Transaksi button pinned right even on small screens */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold text-foreground truncate">
            Finance Transactions
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Pencatatan kas masuk/keluar, transfer, refund, modal &amp; prive (klik 2x kode transaksi biru untuk buka sumber).
          </p>
        </div>
        {canWrite && migrationReady && accounts.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setShowForm((v) => !v);
            }}
            className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs sm:text-sm font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Catat Transaksi
          </button>
        )}
      </div>

      {!migrationReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          Jalankan migrasi{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0003_finance_hpp_accounting_payroll.sql
          </code>{" "}
          dan{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0012_eval_16_12_26.sql
          </code>{" "}
          terlebih dahulu.
        </div>
      )}

      {error && !showForm && (
        <div className="rounded-lg bg-destructive/10 border border-destructive/30 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleRequestSubmit}
          className="bg-card rounded-xl border border-border p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">
              Catat Transaksi Baru
            </h2>
            <button type="button" onClick={() => setShowForm(false)}>
              <X className="h-4 w-4 text-muted-foreground" />
            </button>
          </div>
          {error && (
            <div className="rounded-lg bg-destructive/10 border border-destructive/30 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          {/* Uniform height (h-10) 3-column grid per spec */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* Row 1: Pilihan Transaksi | Pilihan Akun | DD/MM/YY */}
            <div>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                Pilihan Transaksi *
              </label>
              <select
                value={type}
                onChange={(e) => {
                  const next = e.target.value;
                  setType(next);
                  if (next === "prive") setCensorTx(true);
                }}
                className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="expense">Expense (Pengeluaran)</option>
                <option value="income">Income (Tokopedia / Shopee / Penjualan)</option>
                <option value="transfer">Transfer Account</option>
                <option value="refund">Refund</option>
                {canManagePrive && (
                  <option value="capital_injection">Tambah Modal</option>
                )}
                {canManagePrive && (
                  <option value="prive">Prive (Tersensor)</option>
                )}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                Pilihan Akun *
              </label>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.code})
                    {a.current_balance !== undefined ? ` · ${formatIDR(a.current_balance)}` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                Tanggal (DD/MM/YY) *
              </label>
              <DateInputDDMMYY
                value={date}
                onChange={setDate}
                required
                className="w-full h-10"
              />
            </div>

            {/* Row 2: Kategori | Pihak | Deskripsi */}
            <div>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                {type === "transfer" ? "Akun Tujuan *" : "Kategori *"}
              </label>
              {type === "transfer" ? (
                <select
                  required
                  value={destId}
                  onChange={(e) => setDestId(e.target.value)}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">-- Pilih Akun Tujuan --</option>
                  {accounts
                    .filter((a) => a.id !== accountId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.code})
                      </option>
                    ))}
                </select>
              ) : (
                <input
                  required
                  placeholder="Kategori (Operasional, Marketplace, dll)"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              )}
            </div>

            <div>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                Pihak
              </label>
              <input
                placeholder="Pihak terkait (Tokopedia, Shopee, Owner, dll)"
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
                className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                Deskripsi
              </label>
              <input
                placeholder="Deskripsi / Keterangan transaksi"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
              />
            </div>

            {/* Row 3: Nominal | Sensor / Info | Nama Lampiran / No. Bukti */}
            <div>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                Nominal (Rp) *
              </label>
              <input
                type="number"
                required
                min="1"
                placeholder="Masukkan nominal IDR"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm tabular-nums"
              />
            </div>

            <div className="flex items-end">
              {canViewSensitive ? (
                <label className="w-full h-10 rounded-lg border border-input bg-background px-3 flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={type === "prive" || censorTx}
                    disabled={type === "prive"}
                    onChange={(e) => setCensorTx(e.target.checked)}
                  />
                  <EyeOff className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  <span className="truncate">Sensorkan nominal di tabel</span>
                </label>
              ) : (
                <div className="w-full h-10 rounded-lg border border-dashed border-border bg-muted/30 px-3 flex items-center text-xs text-muted-foreground">
                  {selectedSourceAcc
                    ? `Saldo akun: ${formatIDR(selectedSourceAcc.current_balance ?? 0)}`
                    : "Pilih akun kas/bank"}
                </div>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                Nama Lampiran / No. Bukti
              </label>
              <input
                placeholder="No. bukti / nama lampiran (opsional)"
                value={attachmentName}
                onChange={(e) => setAttachmentName(e.target.value)}
                className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60">
            {canApprove ? (
              <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoApprove}
                  onChange={(e) => setAutoApprove(e.target.checked)}
                />
                Langsung Approve &amp; update saldo kas (saldo tidak boleh minus)
              </label>
            ) : (
              <span className="text-xs text-muted-foreground">
                Menunggu approval Finance Manager / Owner
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-50"
            >
              {saving ? "Menyimpan..." : "Simpan Transaksi"}
            </button>
          </div>
        </form>
      )}

      {/* Specific Filters Bar */}
      <div className="bg-card rounded-xl border border-border p-3.5 space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <Filter className="h-3.5 w-3.5" />
          Filter Spesifik Transaksi
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-center text-xs">
          <div className="relative lg:col-span-2">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-3" />
            <input
              placeholder="Cari kode, kategori, pihak, deskripsi..."
              value={fSearch}
              onChange={(e) => setFSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") applyFiltersToUrl();
              }}
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-input bg-background text-xs"
            />
          </div>

          <select
            value={fType}
            onChange={(e) => {
              setFType(e.target.value);
              applyFiltersToUrl({ type: e.target.value });
            }}
            className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs"
          >
            <option value="ALL">Semua Tipe</option>
            <option value="income">Income</option>
            <option value="expense">Expense</option>
            <option value="transfer">Transfer Account</option>
            <option value="refund">Refund</option>
            <option value="capital_injection">Tambah Modal</option>
            <option value="prive">Prive</option>
            <option value="supplier_payment">Pembayaran AP</option>
            <option value="customer_receipt">Pelunasan AR</option>
            <option value="reconciliation">Rekonsiliasi</option>
          </select>

          <select
            value={fAccountId}
            onChange={(e) => {
              setFAccountId(e.target.value);
              applyFiltersToUrl({ accountId: e.target.value });
            }}
            className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs"
          >
            <option value="ALL">Semua Akun Kas/Bank</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.code})
              </option>
            ))}
          </select>

          <select
            value={fStatus}
            onChange={(e) => {
              setFStatus(e.target.value);
              applyFiltersToUrl({ status: e.target.value });
            }}
            className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs"
          >
            <option value="ALL">Semua Status</option>
            <option value="approved">Approved</option>
            <option value="pending">Pending</option>
            <option value="rejected">Rejected</option>
          </select>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => applyFiltersToUrl()}
              className="flex-1 h-9 px-3 rounded-lg bg-primary text-primary-foreground font-medium hover:opacity-90"
            >
              Terapkan
            </button>
            <button
              type="button"
              onClick={resetFilters}
              title="Reset Filter"
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-input bg-background text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
          <div>
            <span className="text-[11px] text-muted-foreground block mb-0.5">Dari Tanggal</span>
            <DateInputDDMMYY
              value={fDateFrom}
              onChange={(v) => {
                setFDateFrom(v);
                applyFiltersToUrl({ dateFrom: v });
              }}
              className="h-9"
            />
          </div>
          <div>
            <span className="text-[11px] text-muted-foreground block mb-0.5">Sampai Tanggal</span>
            <DateInputDDMMYY
              value={fDateTo}
              onChange={(v) => {
                setFDateTo(v);
                applyFiltersToUrl({ dateTo: v });
              }}
              className="h-9"
            />
          </div>
        </div>
      </div>

      {/* Transactions Table — single-line Tanggal, Kode, Nominal, Status */}
      <div className="bg-card rounded-xl border border-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground border-b border-border whitespace-nowrap">
              <tr>
                <th className="text-left px-4 py-3">
                  <button type="button" onClick={() => toggleSort("transaction_date")} className="inline-flex items-center gap-1 hover:text-foreground">
                    Tanggal <SortIcon col="transaction_date" />
                  </button>
                </th>
                <th className="text-left px-4 py-3">
                  <button type="button" onClick={() => toggleSort("transaction_code")} className="inline-flex items-center gap-1 hover:text-foreground">
                    Kode <SortIcon col="transaction_code" />
                  </button>
                </th>
                <th className="text-left px-4 py-3">
                  <button type="button" onClick={() => toggleSort("type")} className="inline-flex items-center gap-1 hover:text-foreground">
                    Tipe / Kategori <SortIcon col="type" />
                  </button>
                </th>
                <th className="text-left px-4 py-3">
                  <button type="button" onClick={() => toggleSort("account")} className="inline-flex items-center gap-1 hover:text-foreground">
                    Akun <SortIcon col="account" />
                  </button>
                </th>
                <th className="text-left px-4 py-3">
                  <button type="button" onClick={() => toggleSort("counterparty")} className="inline-flex items-center gap-1 hover:text-foreground">
                    Pihak &amp; Deskripsi <SortIcon col="counterparty" />
                  </button>
                </th>
                <th className="text-right px-4 py-3">
                  <button type="button" onClick={() => toggleSort("amount")} className="inline-flex items-center gap-1 hover:text-foreground ml-auto">
                    Nominal <SortIcon col="amount" />
                  </button>
                </th>
                <th className="text-left px-4 py-3">
                  <button type="button" onClick={() => toggleSort("approval_status")} className="inline-flex items-center gap-1 hover:text-foreground">
                    Status <SortIcon col="approval_status" />
                  </button>
                </th>
                <th className="text-right px-4 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {sortedTransactions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-muted-foreground">
                    Belum ada transaksi keuangan yang sesuai filter.
                  </td>
                </tr>
              ) : (
                sortedTransactions.map((tx) => {
                  const linkTarget = resolveTransactionLink(tx, hasPayrollAccess);
                  const nominalClass = getNominalColorClass(tx);
                  return (
                    <tr key={tx.id} className="hover:bg-muted/20">
                      <td className="px-4 py-3 text-xs text-muted-foreground tabular-nums whitespace-nowrap align-top">
                        {formatDate(tx.transaction_date)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap align-top">
                        <button
                          type="button"
                          onClick={() => handleCodeClick(tx)}
                          title={linkTarget ? "Klik 2x berturut-turut untuk membuka detail terkait" : undefined}
                          className={`text-xs font-mono font-semibold text-left whitespace-nowrap ${
                            linkTarget
                              ? "text-indigo-600 dark:text-indigo-400 underline decoration-indigo-400/50 hover:text-indigo-700 cursor-pointer"
                              : "text-foreground cursor-default"
                          }`}
                        >
                          {tx.transaction_code}
                        </button>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap align-top">
                        <span className="text-xs font-medium uppercase text-foreground">
                          {TX_TYPE_LABELS[tx.type] ?? tx.type.replace("_", " ")}
                        </span>
                        <p className="text-xs text-muted-foreground">{tx.category}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-foreground whitespace-nowrap align-top">
                        {tx.account?.name ?? "-"}
                        {tx.dest ? ` → ${tx.dest.name}` : ""}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground align-top min-w-[200px] max-w-xs">
                        <p className="font-medium text-foreground inline-flex items-center gap-1">
                          {tx.is_censored && <Lock className="h-3 w-3 text-amber-600 shrink-0" />}
                          <span>{tx.counterparty_name ?? "-"}</span>
                        </p>
                        {tx.description && (
                          <p className="text-muted-foreground whitespace-normal break-words">
                            {tx.description}
                          </p>
                        )}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap align-top ${nominalClass}`}
                      >
                        {tx.is_censored ? "Rp\u00A0••••••••" : formatIDR(tx.amount)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap align-top">
                        <PaymentStatusBadge status={tx.approval_status} />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap align-top">
                        {canApprove && tx.approval_status === "pending" && (
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={() => setPendingApproval({ tx, action: "approve" })}
                              className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25"
                              title="Approve"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingApproval({ tx, action: "reject" })}
                              className="p-1.5 rounded-lg bg-destructive/15 text-destructive hover:bg-destructive/25"
                              title="Reject"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmActionDialog
        open={confirmSaveOpen}
        title="Konfirmasi Catat Transaksi Keuangan"
        description="Pastikan tipe, akun kas/bank, dan nominal sudah benar sebelum disimpan."
        details={[
          `Tipe: ${TX_TYPE_LABELS[type] ?? type}`,
          `Akun: ${selectedSourceAcc?.name ?? "-"}`,
          `Tanggal: ${formatDate(date)}`,
          `Nominal: ${formatIDR(amount)}`,
        ]}
        loading={saving}
        onConfirm={commitSaveTransaction}
        onCancel={() => setConfirmSaveOpen(false)}
      />

      <ConfirmActionDialog
        open={Boolean(pendingApproval)}
        title={pendingApproval?.action === "approve" ? "Approve Transaksi" : "Reject Transaksi"}
        description={
          pendingApproval?.action === "approve"
            ? "Menyetujui transaksi ini akan langsung mengubah saldo akun kas/bank."
            : "Transaksi yang ditolak tidak akan memengaruhi saldo kas."
        }
        details={
          pendingApproval
            ? [
                `Kode: ${pendingApproval.tx.transaction_code}`,
                `Nominal: ${pendingApproval.tx.is_censored ? "Rp ••••••••" : formatIDR(pendingApproval.tx.amount)}`,
              ]
            : undefined
        }
        destructive={pendingApproval?.action === "reject"}
        loading={saving}
        onConfirm={commitApproval}
        onCancel={() => setPendingApproval(null)}
      />
    </div>
  );
}
