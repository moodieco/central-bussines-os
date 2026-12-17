"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ExternalLink,
  Landmark,
  Lock,
  Plus,
  Scale,
  Wallet,
  X,
} from "lucide-react";
import { formatDate, formatIDR } from "@/lib/core/format";
import {
  ConfirmActionDialog,
  DateInputDDMMYY,
  PaymentStatusBadge,
} from "@/components/kit/confirm-dialog";

interface FinanceAccount {
  id: string;
  code: string;
  name: string;
  account_type: "bank" | "cash" | "petty_cash";
  bank_name: string | null;
  account_number: string | null;
  current_balance: number;
}

interface ReconRow {
  id: string;
  statement_date: string;
  statement_balance: number;
  system_balance: number;
  difference: number;
  status: string;
  notes: string | null;
  finance_accounts?: { name: string; code: string } | null;
}

interface AccountTxRow {
  id: string;
  transaction_code: string;
  type: string;
  account_id: string;
  destination_account_id: string | null;
  category: string;
  amount: number;
  transaction_date: string;
  counterparty_name: string | null;
  description: string | null;
  approval_status: string;
  is_censored?: boolean;
  account?: { name: string; code: string } | null;
  dest?: { name: string; code: string } | null;
}

type ReconSortKey =
  | "statement_date"
  | "account"
  | "system_balance"
  | "statement_balance"
  | "difference"
  | "status";

export function CashBankManager({
  accounts,
  reconciliations,
  transactions = [],
  canWrite,
  migrationReady,
}: {
  accounts: FinanceAccount[];
  reconciliations: ReconRow[];
  transactions?: AccountTxRow[];
  canWrite: boolean;
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [showNew, setShowNew] = useState(false);
  const [showRecon, setShowRecon] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState<FinanceAccount | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState<"bank" | "cash" | "petty_cash">("bank");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [openingBalance, setOpeningBalance] = useState("");

  const [reconAccountId, setReconAccountId] = useState(accounts[0]?.id ?? "");
  const [reconDate, setReconDate] = useState(new Date().toISOString().slice(0, 10));
  const [reconBalance, setReconBalance] = useState("");
  const [reconNotes, setReconNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmReconOpen, setConfirmReconOpen] = useState(false);

  const [sortKey, setSortKey] = useState<ReconSortKey>("statement_date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  function toggleSort(key: ReconSortKey) {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "statement_date" ? "desc" : "asc");
    }
  }

  function SortIcon({ col }: { col: ReconSortKey }) {
    if (sortKey !== col) return <ArrowUpDown className="h-3 w-3 opacity-50" />;
    return sortDir === "asc" ? (
      <ArrowUp className="h-3 w-3 text-primary" />
    ) : (
      <ArrowDown className="h-3 w-3 text-primary" />
    );
  }

  const sortedReconciliations = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    return [...reconciliations].sort((a, b) => {
      if (sortKey === "statement_date") return a.statement_date.localeCompare(b.statement_date) * dir;
      if (sortKey === "account")
        return (a.finance_accounts?.name ?? "").localeCompare(b.finance_accounts?.name ?? "") * dir;
      if (sortKey === "system_balance")
        return (Number(a.system_balance) - Number(b.system_balance)) * dir;
      if (sortKey === "statement_balance")
        return (Number(a.statement_balance) - Number(b.statement_balance)) * dir;
      if (sortKey === "difference") return (Number(a.difference) - Number(b.difference)) * dir;
      return a.status.localeCompare(b.status) * dir;
    });
  }, [reconciliations, sortKey, sortDir]);

  const selectedAccountTxs = useMemo(() => {
    if (!selectedAccount) return [];
    return transactions.filter(
      (t) =>
        t.account_id === selectedAccount.id ||
        t.destination_account_id === selectedAccount.id
    );
  }, [selectedAccount, transactions]);

  const totalCash = accounts.reduce((sum, a) => sum + Number(a.current_balance ?? 0), 0);

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await fetch("/api/finance/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        account_type: accountType,
        bank_name: bankName || null,
        account_number: accountNumber || null,
        opening_balance: Number(openingBalance) || 0,
      }),
    });
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError(json.error ?? "Gagal menambah akun");
      return;
    }
    setShowNew(false);
    setName("");
    setBankName("");
    setAccountNumber("");
    setOpeningBalance("");
    router.refresh();
  }

  function handleRequestRecon(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (Number(reconBalance) < 0) {
      setError("Saldo akun tidak diperbolehkan minus.");
      return;
    }
    setConfirmReconOpen(true);
  }

  async function commitReconcile() {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/finance/accounts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        account_id: reconAccountId,
        statement_date: reconDate,
        statement_balance: Number(reconBalance) || 0,
        notes: reconNotes || null,
      }),
    });
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    setConfirmReconOpen(false);
    if (!res.ok) {
      setError(json.error ?? "Gagal melakukan rekonsiliasi akun");
      return;
    }
    setShowRecon(false);
    setReconBalance("");
    setReconNotes("");
    router.refresh();
  }

  const reconTargetAccount = accounts.find((a) => a.id === reconAccountId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Cash &amp; Bank</h1>
          <p className="text-sm text-muted-foreground">
            Klik kartu akun untuk melihat riwayat transaksi akun. Rekonsiliasi langsung menyesuaikan saldo akun kas/bank.
          </p>
        </div>
        {canWrite && migrationReady && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setShowRecon((v) => !v);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-border bg-card text-sm font-medium text-foreground hover:bg-muted"
            >
              <Scale className="h-4 w-4" />
              Rekonsiliasi Akun
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setShowNew((v) => !v);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              Tambah Akun Kas/Bank
            </button>
          </div>
        )}
      </div>

      {!migrationReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          Jalankan migrasi{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0003_finance_hpp_accounting_payroll.sql
          </code>{" "}
          di Supabase SQL Editor untuk mengaktifkan modul Kas &amp; Bank.
        </div>
      )}

      {error && (
        <div className="rounded-lg bg-destructive/10 border border-destructive/30 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}

      <div className="bg-card rounded-xl border border-border p-5">
        <p className="text-xs font-medium text-muted-foreground">Total Posisi Kas &amp; Bank</p>
        <p className="text-3xl font-semibold text-foreground mt-1 tabular-nums whitespace-nowrap">
          {formatIDR(totalCash)}
        </p>
      </div>

      {showNew && (
        <form
          onSubmit={handleCreateAccount}
          className="bg-card rounded-xl border border-border p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">Akun Kas / Bank Baru</h2>
            <button type="button" onClick={() => setShowNew(false)}>
              <X className="h-4 w-4 text-muted-foreground" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="h-10 rounded-lg border border-dashed border-border bg-muted/40 px-3 text-xs text-muted-foreground flex items-center">
              Kode Akun: Otomatis oleh sistem
            </div>
            <input
              required
              placeholder="Nama Akun (cth: Bank Giro)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
            />
            <select
              value={accountType}
              onChange={(e) => setAccountType(e.target.value as "bank" | "cash" | "petty_cash")}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
            >
              <option value="bank">Bank Account</option>
              <option value="cash">Cash Account</option>
              <option value="petty_cash">Petty Cash</option>
            </select>
            <input
              placeholder="Nama Bank (opsional)"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
            />
            <input
              placeholder="No. Rekening (opsional)"
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
            />
            <input
              type="number"
              min="0"
              placeholder="Saldo Awal (Rp)"
              value={openingBalance}
              onChange={(e) => setOpeningBalance(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
            >
              {saving ? "Menyimpan..." : "Simpan Akun"}
            </button>
          </div>
        </form>
      )}

      {showRecon && (
        <form
          onSubmit={handleRequestRecon}
          className="bg-card rounded-xl border border-border p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Rekonsiliasi Saldo Akun</h2>
              <p className="text-xs text-muted-foreground">
                Menyesuaikan saldo kas/bank/petty cash di sistem secara langsung agar sesuai dengan saldo riil dan tercatat di daftar transaksi.
              </p>
            </div>
            <button type="button" onClick={() => setShowRecon(false)}>
              <X className="h-4 w-4 text-muted-foreground" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={reconAccountId}
              onChange={(e) => setReconAccountId(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({formatIDR(a.current_balance)})
                </option>
              ))}
            </select>
            <DateInputDDMMYY
              value={reconDate}
              onChange={setReconDate}
              className="h-10"
            />
            <input
              type="number"
              required
              min="0"
              placeholder="Saldo Aktual Riil (Rp)"
              value={reconBalance}
              onChange={(e) => setReconBalance(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
            />
            <input
              placeholder="Catatan penyesuaian"
              value={reconNotes}
              onChange={(e) => setReconNotes(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
            >
              Simpan &amp; Sesuaikan Saldo
            </button>
          </div>
        </form>
      )}

      {/* Clickable Account Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {accounts.map((acc) => (
          <button
            key={acc.id}
            type="button"
            onClick={() => setSelectedAccount(acc)}
            className="text-left bg-card rounded-xl border border-border p-5 space-y-2 hover:border-primary/50 hover:shadow-sm transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono text-muted-foreground">{acc.code}</span>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 uppercase">
                {acc.account_type.replace("_", " ")}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {acc.account_type === "bank" ? (
                <Landmark className="h-4 w-4 text-primary" />
              ) : (
                <Wallet className="h-4 w-4 text-primary" />
              )}
              <h3 className="font-semibold text-foreground group-hover:text-primary transition-colors">
                {acc.name}
              </h3>
            </div>
            {acc.bank_name && (
              <p className="text-xs text-muted-foreground">
                {acc.bank_name} {acc.account_number ? `· ${acc.account_number}` : ""}
              </p>
            )}
            <div className="flex items-end justify-between pt-2">
              <p className="text-xl font-semibold text-foreground tabular-nums whitespace-nowrap">
                {formatIDR(acc.current_balance)}
              </p>
              <span className="text-[11px] font-medium text-primary opacity-80 group-hover:underline">
                Lihat Transaksi →
              </span>
            </div>
          </button>
        ))}
      </div>

      {reconciliations.length > 0 && (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <h2 className="text-sm font-semibold text-foreground">
              Riwayat Rekonsiliasi Akun
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground border-b border-border whitespace-nowrap">
                <tr>
                  <th className="text-left px-5 py-2.5">
                    <button type="button" onClick={() => toggleSort("statement_date")} className="inline-flex items-center gap-1 hover:text-foreground">
                      Tanggal <SortIcon col="statement_date" />
                    </button>
                  </th>
                  <th className="text-left px-5 py-2.5">
                    <button type="button" onClick={() => toggleSort("account")} className="inline-flex items-center gap-1 hover:text-foreground">
                      Akun <SortIcon col="account" />
                    </button>
                  </th>
                  <th className="text-right px-5 py-2.5">
                    <button type="button" onClick={() => toggleSort("system_balance")} className="inline-flex items-center gap-1 hover:text-foreground ml-auto">
                      Saldo Sebelum <SortIcon col="system_balance" />
                    </button>
                  </th>
                  <th className="text-right px-5 py-2.5">
                    <button type="button" onClick={() => toggleSort("statement_balance")} className="inline-flex items-center gap-1 hover:text-foreground ml-auto">
                      Saldo Aktual <SortIcon col="statement_balance" />
                    </button>
                  </th>
                  <th className="text-right px-5 py-2.5">
                    <button type="button" onClick={() => toggleSort("difference")} className="inline-flex items-center gap-1 hover:text-foreground ml-auto">
                      Selisih <SortIcon col="difference" />
                    </button>
                  </th>
                  <th className="text-left px-5 py-2.5">
                    <button type="button" onClick={() => toggleSort("status")} className="inline-flex items-center gap-1 hover:text-foreground">
                      Status <SortIcon col="status" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {sortedReconciliations.map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-2.5 text-xs tabular-nums whitespace-nowrap">
                      {formatDate(r.statement_date)}
                    </td>
                    <td className="px-5 py-2.5 text-xs font-medium whitespace-nowrap">
                      {r.finance_accounts?.name ?? "-"}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-right tabular-nums whitespace-nowrap">
                      {formatIDR(r.system_balance)}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-right tabular-nums whitespace-nowrap">
                      {formatIDR(r.statement_balance)}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-right font-mono tabular-nums whitespace-nowrap">
                      {formatIDR(r.difference)}
                    </td>
                    <td className="px-5 py-2.5 text-xs whitespace-nowrap">
                      <PaymentStatusBadge status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Account Detail Transaction Modal */}
      {selectedAccount && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[1px]">
          <div className="bg-card text-foreground border border-border rounded-2xl w-full max-w-4xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3 bg-muted/30">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold">{selectedAccount.name}</h3>
                  <span className="text-xs font-mono text-muted-foreground">({selectedAccount.code})</span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Saldo Saat Ini:{" "}
                  <strong className="text-foreground tabular-nums">
                    {formatIDR(selectedAccount.current_balance)}
                  </strong>{" "}
                  · {selectedAccountTxs.length} transaksi tercatat
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  href={`/finance/transactions?accountId=${selectedAccount.id}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background text-xs font-medium hover:bg-muted"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Buka di Daftar Transaksi
                </Link>
                <button
                  type="button"
                  onClick={() => setSelectedAccount(null)}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 border-b border-border text-muted-foreground sticky top-0 whitespace-nowrap">
                  <tr>
                    <th className="text-left px-4 py-2.5">Tanggal</th>
                    <th className="text-left px-4 py-2.5">Kode</th>
                    <th className="text-left px-4 py-2.5">Tipe &amp; Kategori</th>
                    <th className="text-left px-4 py-2.5">Pihak &amp; Deskripsi</th>
                    <th className="text-right px-4 py-2.5">Nominal</th>
                    <th className="text-left px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {selectedAccountTxs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-10 text-center text-muted-foreground">
                        Belum ada transaksi pada akun ini.
                      </td>
                    </tr>
                  ) : (
                    selectedAccountTxs.map((tx) => {
                      const isCredit =
                        tx.destination_account_id === selectedAccount.id ||
                        tx.type === "income" ||
                        tx.type === "customer_receipt" ||
                        tx.type === "capital_injection" ||
                        (tx.type === "reconciliation" && tx.description?.includes("(+)"));
                      return (
                        <tr key={tx.id} className="hover:bg-muted/20">
                          <td className="px-4 py-2.5 tabular-nums whitespace-nowrap">
                            {formatDate(tx.transaction_date)}
                          </td>
                          <td className="px-4 py-2.5 font-mono font-semibold whitespace-nowrap">
                            {tx.transaction_code}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className="font-medium uppercase">{tx.type.replace("_", " ")}</span>
                            <p className="text-muted-foreground">{tx.category}</p>
                          </td>
                          <td className="px-4 py-2.5">
                            <p className="font-medium text-foreground inline-flex items-center gap-1">
                              {tx.is_censored && <Lock className="h-3 w-3 text-amber-600" />}
                              {tx.counterparty_name ?? "-"}
                            </p>
                            {tx.description && (
                              <p className="text-muted-foreground break-words">{tx.description}</p>
                            )}
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                              tx.is_censored
                                ? "text-muted-foreground"
                                : isCredit
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {tx.is_censored ? "Rp\u00A0••••••••" : formatIDR(tx.amount)}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <PaymentStatusBadge status={tx.approval_status} />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <ConfirmActionDialog
        open={confirmReconOpen}
        title="Konfirmasi Rekonsiliasi Saldo Akun"
        description="Saldo akun akan langsung disesuaikan ke nilai aktual dan dicatat ke Daftar Transaksi Finance."
        details={[
          `Akun: ${reconTargetAccount?.name ?? "-"}`,
          `Saldo Sistem: ${formatIDR(reconTargetAccount?.current_balance ?? 0)}`,
          `Saldo Baru: ${formatIDR(reconBalance || 0)}`,
          `Tanggal: ${formatDate(reconDate)}`,
        ]}
        loading={saving}
        onConfirm={commitReconcile}
        onCancel={() => setConfirmReconOpen(false)}
      />
    </div>
  );
}
