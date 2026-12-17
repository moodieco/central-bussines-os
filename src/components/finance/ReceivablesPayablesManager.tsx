"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ArrowUpDown, Plus, X } from "lucide-react";
import { formatDate, formatIDR } from "@/lib/core/format";
import {
  ConfirmActionDialog,
  DateInputDDMMYY,
  PaymentStatusBadge,
} from "@/components/kit/confirm-dialog";

interface AccountOption {
  id: string;
  name: string;
  current_balance?: number;
}

interface LedgerPartyItem {
  id: string;
  code: string;
  party_name: string;
  user_name?: string;
  issue_date: string;
  due_date: string;
  total_amount: number;
  paid_amount: number;
  status: string;
  notes: string | null;
  payments: {
    id: string;
    payment_date: string;
    amount: number;
    payment_method: string;
    reference_no: string | null;
  }[];
}

type SortKey =
  | "code"
  | "party_name"
  | "user_name"
  | "due_date"
  | "total_amount"
  | "paid_amount"
  | "remaining"
  | "status";

export function ReceivablesPayablesManager({
  mode,
  items,
  accounts,
  canWrite,
  migrationReady,
}: {
  mode: "ar" | "ap";
  items: LedgerPartyItem[];
  accounts: AccountOption[];
  canWrite: boolean;
  migrationReady: boolean;
}) {
  const router = useRouter();
  const isAR = mode === "ar";
  const endpoint = isAR ? "/api/finance/receivables" : "/api/finance/payables";

  const [showNew, setShowNew] = useState(false);
  const [partyName, setPartyName] = useState("");
  const [partyContact, setPartyContact] = useState("");
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [totalAmount, setTotalAmount] = useState("");
  const [notes, setNotes] = useState("");

  const [payingItem, setPayingItem] = useState<LedgerPartyItem | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payAccountId, setPayAccountId] = useState(accounts[0]?.id ?? "");
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payRef, setPayRef] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmPayOpen, setConfirmPayOpen] = useState(false);
  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);

  const [statusFilter, setStatusFilter] = useState<"ALL" | "unpaid" | "partial" | "paid">("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("due_date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("asc");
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

  const filteredAndSortedItems = useMemo(() => {
    const filtered = items.filter((item) => {
      const norm = item.status.toLowerCase();
      if (statusFilter === "ALL") return true;
      if (statusFilter === "paid") return norm === "paid";
      if (statusFilter === "partial") return norm === "partial";
      return norm !== "paid" && norm !== "partial";
    });

    const dir = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      // Default setting: PAID rows always placed at the bottom unless user filtered by status or explicitly sorted by status
      if (statusFilter === "ALL" && sortKey !== "status") {
        const aPaid = a.status.toLowerCase() === "paid" ? 1 : 0;
        const bPaid = b.status.toLowerCase() === "paid" ? 1 : 0;
        if (aPaid !== bPaid) return aPaid - bPaid;
      }

      if (sortKey === "total_amount") return (Number(a.total_amount) - Number(b.total_amount)) * dir;
      if (sortKey === "paid_amount") return (Number(a.paid_amount) - Number(b.paid_amount)) * dir;
      if (sortKey === "remaining") {
        const ra = Number(a.total_amount) - Number(a.paid_amount);
        const rb = Number(b.total_amount) - Number(b.paid_amount);
        return (ra - rb) * dir;
      }
      if (sortKey === "user_name")
        return (a.user_name ?? "").localeCompare(b.user_name ?? "") * dir;
      return String(a[sortKey] ?? "").localeCompare(String(b[sortKey] ?? "")) * dir;
    });
  }, [items, statusFilter, sortKey, sortDir]);

  const totalOutstanding = items.reduce(
    (s, x) => s + Math.max(0, Number(x.total_amount) - Number(x.paid_amount)),
    0
  );

  function handleRequestCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!Number(totalAmount) || Number(totalAmount) <= 0) {
      setError("Total tagihan harus > 0.");
      return;
    }
    setConfirmCreateOpen(true);
  }

  async function commitCreate() {
    setSaving(true);
    setError(null);
    const payload = isAR
      ? {
          customer_name: partyName,
          customer_contact: partyContact || null,
          issue_date: issueDate,
          due_date: dueDate,
          total_amount: Number(totalAmount),
          notes: notes || null,
        }
      : {
          supplier_name: partyName,
          supplier_contact: partyContact || null,
          issue_date: issueDate,
          due_date: dueDate,
          total_amount: Number(totalAmount),
          notes: notes || null,
        };
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    setConfirmCreateOpen(false);
    if (!res.ok) {
      setError(json.error ?? "Gagal menyimpan data");
      return;
    }
    setShowNew(false);
    setPartyName("");
    setPartyContact("");
    setTotalAmount("");
    setNotes("");
    router.refresh();
  }

  function handleRequestPay(e: React.FormEvent) {
    e.preventDefault();
    if (!payingItem) return;
    setError(null);
    if (!payAccountId) {
      setError("Pilih akun kas/bank terlebih dahulu.");
      return;
    }
    if (!Number(payAmount) || Number(payAmount) <= 0) {
      setError("Nominal pembayaran harus > 0.");
      return;
    }
    setConfirmPayOpen(true);
  }

  async function commitPay() {
    if (!payingItem) return;
    setSaving(true);
    setError(null);
    const payload = isAR
      ? {
          receivable_id: payingItem.id,
          account_id: payAccountId,
          payment_date: payDate,
          amount: Number(payAmount),
          reference_no: payRef || null,
        }
      : {
          payable_id: payingItem.id,
          account_id: payAccountId,
          payment_date: payDate,
          amount: Number(payAmount),
          reference_no: payRef || null,
        };
    const res = await fetch(endpoint, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    setConfirmPayOpen(false);
    if (!res.ok) {
      setError(json.error ?? "Gagal memproses pembayaran");
      return;
    }
    setPayingItem(null);
    setPayAmount("");
    setPayRef("");
    router.refresh();
  }

  const payAccountObj = accounts.find((a) => a.id === payAccountId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">
            {isAR ? "Accounts Receivable (Piutang)" : "Accounts Payable (Hutang)"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {isAR
              ? "Invoice pelanggan, sisa piutang, jatuh tempo, dan riwayat pembayaran (PAID otomatis di bawah)."
              : "Tagihan supplier/vendor, sisa hutang, dan riwayat pembayaran (PAID otomatis di bawah)."}
          </p>
        </div>
        {canWrite && migrationReady && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setShowNew((v) => !v);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            {isAR ? "Buat Invoice" : "Catat Tagihan Supplier"}
          </button>
        )}
      </div>

      {!migrationReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          Jalankan migrasi{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0003_finance_hpp_accounting_payroll.sql
          </code>{" "}
          di Supabase SQL Editor terlebih dahulu.
        </div>
      )}

      {error && (
        <div className="rounded-lg bg-destructive/10 border border-destructive/30 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 bg-card rounded-xl border border-border p-5">
        <div>
          <p className="text-xs font-medium text-muted-foreground">
            {isAR ? "Total Sisa Piutang (Outstanding AR)" : "Total Sisa Hutang (Outstanding AP)"}
          </p>
          <p className="text-2xl font-semibold text-foreground mt-1 tabular-nums whitespace-nowrap">
            {formatIDR(totalOutstanding)}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground font-medium">Filter Status:</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-medium"
          >
            <option value="ALL">Default (Unpaid di Atas, Paid di Bawah)</option>
            <option value="unpaid">Unpaid Only</option>
            <option value="partial">Partial Only</option>
            <option value="paid">Paid Only</option>
          </select>
        </div>
      </div>

      {showNew && (
        <form
          onSubmit={handleRequestCreate}
          className="bg-card rounded-xl border border-border p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">
              {isAR ? "Invoice Baru" : "Tagihan Supplier Baru"}
            </h2>
            <button type="button" onClick={() => setShowNew(false)}>
              <X className="h-4 w-4 text-muted-foreground" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              placeholder={isAR ? "Nama Customer" : "Nama Supplier"}
              value={partyName}
              onChange={(e) => setPartyName(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
            />
            <input
              placeholder="Kontak (opsional)"
              value={partyContact}
              onChange={(e) => setPartyContact(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
            />
            <input
              type="number"
              required
              min="1"
              placeholder="Total Tagihan (IDR)"
              value={totalAmount}
              onChange={(e) => setTotalAmount(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
            />
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">Tanggal Terbit</label>
              <DateInputDDMMYY value={issueDate} onChange={setIssueDate} className="h-10" />
            </div>
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">Jatuh Tempo</label>
              <DateInputDDMMYY value={dueDate} onChange={setDueDate} className="h-10" />
            </div>
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">Catatan</label>
              <input
                placeholder="Catatan"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
            >
              {saving ? "Menyimpan..." : "Simpan"}
            </button>
          </div>
        </form>
      )}

      {payingItem && (
        <form
          onSubmit={handleRequestPay}
          className="bg-card rounded-xl border border-primary/40 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">
              Catat Pembayaran: {payingItem.code} ({payingItem.party_name}) · Sisa{" "}
              {formatIDR(Number(payingItem.total_amount) - Number(payingItem.paid_amount))}
            </h2>
            <button type="button" onClick={() => setPayingItem(null)}>
              <X className="h-4 w-4 text-muted-foreground" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="number"
              required
              min="1"
              max={Number(payingItem.total_amount) - Number(payingItem.paid_amount)}
              placeholder="Nominal Bayar (Rp)"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
            />
            <select
              required
              value={payAccountId}
              onChange={(e) => setPayAccountId(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.current_balance !== undefined ? ` (${formatIDR(a.current_balance)})` : ""}
                </option>
              ))}
            </select>
            <DateInputDDMMYY value={payDate} onChange={setPayDate} className="h-10" />
            <input
              placeholder="No. Referensi Transfer"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
            >
              {saving ? "Memproses..." : "Simpan Pembayaran"}
            </button>
          </div>
        </form>
      )}

      <div className="bg-card rounded-xl border border-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground border-b border-border whitespace-nowrap">
              <tr>
                <th className="text-left px-4 py-3">
                  <button type="button" onClick={() => toggleSort("code")} className="inline-flex items-center gap-1 hover:text-foreground">
                    Kode <SortIcon col="code" />
                  </button>
                </th>
                <th className="text-left px-4 py-3">
                  <button type="button" onClick={() => toggleSort("party_name")} className="inline-flex items-center gap-1 hover:text-foreground">
                    {isAR ? "Customer" : "Supplier"} <SortIcon col="party_name" />
                  </button>
                </th>
                <th className="text-left px-4 py-3">
                  <button type="button" onClick={() => toggleSort("user_name")} className="inline-flex items-center gap-1 hover:text-foreground">
                    User <SortIcon col="user_name" />
                  </button>
                </th>
                <th className="text-left px-4 py-3">
                  <button type="button" onClick={() => toggleSort("due_date")} className="inline-flex items-center gap-1 hover:text-foreground">
                    Jatuh Tempo <SortIcon col="due_date" />
                  </button>
                </th>
                <th className="text-right px-4 py-3">
                  <button type="button" onClick={() => toggleSort("total_amount")} className="inline-flex items-center gap-1 hover:text-foreground ml-auto">
                    Total <SortIcon col="total_amount" />
                  </button>
                </th>
                <th className="text-right px-4 py-3">
                  <button type="button" onClick={() => toggleSort("paid_amount")} className="inline-flex items-center gap-1 hover:text-foreground ml-auto">
                    Terbayar <SortIcon col="paid_amount" />
                  </button>
                </th>
                <th className="text-right px-4 py-3">
                  <button type="button" onClick={() => toggleSort("remaining")} className="inline-flex items-center gap-1 hover:text-foreground ml-auto">
                    Sisa <SortIcon col="remaining" />
                  </button>
                </th>
                <th className="text-left px-4 py-3">
                  <button type="button" onClick={() => toggleSort("status")} className="inline-flex items-center gap-1 hover:text-foreground">
                    Status <SortIcon col="status" />
                  </button>
                </th>
                <th className="text-right px-4 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {filteredAndSortedItems.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-10 text-center text-muted-foreground">
                    Belum ada data yang sesuai filter.
                  </td>
                </tr>
              ) : (
                filteredAndSortedItems.map((item) => {
                  const remaining = Number(item.total_amount) - Number(item.paid_amount);
                  return (
                    <tr key={item.id} className="hover:bg-muted/20">
                      <td className="px-4 py-3 font-mono text-xs font-semibold whitespace-nowrap">
                        {item.code}
                      </td>
                      <td className="px-4 py-3 text-sm font-medium text-foreground">
                        {item.party_name}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                        {item.user_name ?? "System"}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                        {formatDate(item.due_date)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        {formatIDR(item.total_amount)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-emerald-600 tabular-nums whitespace-nowrap">
                        {formatIDR(item.paid_amount)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
                        {formatIDR(remaining)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <PaymentStatusBadge status={item.status} />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {canWrite && remaining > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setError(null);
                              setPayingItem(item);
                              setPayAmount("");
                            }}
                            className="text-xs font-medium px-2.5 py-1 rounded-lg border border-border hover:bg-muted"
                          >
                            Bayar
                          </button>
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
        open={confirmCreateOpen}
        title={isAR ? "Konfirmasi Buat Invoice" : "Konfirmasi Catat Tagihan"}
        description="Simpan tagihan baru ke ledger Finance?"
        details={[
          `${isAR ? "Customer" : "Supplier"}: ${partyName}`,
          `Nominal: ${formatIDR(totalAmount || 0)}`,
          `Jatuh Tempo: ${formatDate(dueDate)}`,
        ]}
        loading={saving}
        onConfirm={commitCreate}
        onCancel={() => setConfirmCreateOpen(false)}
      />

      <ConfirmActionDialog
        open={confirmPayOpen}
        title="Konfirmasi Pembayaran"
        description={
          isAR
            ? "Pembayaran diterima akan menambah saldo akun & tercatat ke Daftar Transaksi."
            : "Pembayaran hutang akan mengurangi saldo akun (ditolak jika minus) & tercatat ke Daftar Transaksi."
        }
        details={
          payingItem
            ? [
                `Kode: ${payingItem.code} (${payingItem.party_name})`,
                `Akun: ${payAccountObj?.name ?? "-"}`,
                `Nominal: ${formatIDR(payAmount || 0)}`,
                `Tanggal: ${formatDate(payDate)}`,
              ]
            : undefined
        }
        loading={saving}
        onConfirm={commitPay}
        onCancel={() => setConfirmPayOpen(false)}
      />
    </div>
  );
}
