"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Lock, Plus, RotateCcw, X } from "lucide-react";
import { ConfirmActionDialog, DateInputDDMMYY } from "@/components/kit/confirm-dialog";
import { formatDate, formatIDR } from "@/lib/core/format";

interface CoaAccount {
  id: string;
  code: string;
  name: string;
  account_type: "asset" | "liability" | "equity" | "revenue" | "expense";
  normal_balance: "debit" | "credit";
}

interface JournalLine {
  id: string;
  account_id: string;
  description: string | null;
  debit: number;
  credit: number;
  chart_of_accounts?: { code: string; name: string; account_type: string } | null;
}

interface JournalEntry {
  id: string;
  journal_code: string;
  entry_date: string;
  description: string;
  status: "draft" | "posted" | "reversed";
  total_debit: number;
  total_credit: number;
  journal_lines: JournalLine[];
}

interface PeriodRow {
  id: string;
  period_code: string;
  start_date: string;
  end_date: string;
  status: "open" | "closed";
}

export function AccountingManager({
  accounts,
  journals,
  periods,
  canPost,
  migrationReady,
}: {
  accounts: CoaAccount[];
  journals: JournalEntry[];
  periods: PeriodRow[];
  canPost: boolean;
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<
    "journals" | "coa" | "trial" | "statements" | "periods"
  >("journals");

  const [showJournalForm, setShowJournalForm] = useState(false);
  const [entryDate, setEntryDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState<
    { account_id: string; debit: string; credit: string }[]
  >([
    { account_id: accounts[0]?.id ?? "", debit: "", credit: "" },
    { account_id: accounts[1]?.id ?? accounts[0]?.id ?? "", debit: "", credit: "" },
  ]);

  const [coaCode, setCoaCode] = useState("");
  const [coaName, setCoaName] = useState("");
  const [coaType, setCoaType] = useState<CoaAccount["account_type"]>("expense");

  const [closePeriodCode, setClosePeriodCode] = useState(
    new Date().toISOString().slice(0, 7)
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmJournalOpen, setConfirmJournalOpen] = useState(false);

  const sumDebit = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const sumCredit = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  const isBalanced = sumDebit > 0 && Math.abs(sumDebit - sumCredit) < 0.01;

  // Compute Trial Balance & Statements from all posted/reversed journals
  const accountTotals = new Map<string, { debit: number; credit: number }>();
  for (const j of journals) {
    for (const l of j.journal_lines ?? []) {
      const cur = accountTotals.get(l.account_id) ?? { debit: 0, credit: 0 };
      cur.debit += Number(l.debit);
      cur.credit += Number(l.credit);
      accountTotals.set(l.account_id, cur);
    }
  }

  const trialRows = accounts.map((a) => {
    const t = accountTotals.get(a.id) ?? { debit: 0, credit: 0 };
    const net =
      a.normal_balance === "debit" ? t.debit - t.credit : t.credit - t.debit;
    return { ...a, debit: t.debit, credit: t.credit, net };
  });

  const revenueTotal = trialRows
    .filter((r) => r.account_type === "revenue")
    .reduce((s, r) => s + r.net, 0);
  const expenseTotal = trialRows
    .filter((r) => r.account_type === "expense")
    .reduce((s, r) => s + r.net, 0);
  const netIncome = revenueTotal - expenseTotal;

  const assetTotal = trialRows
    .filter((r) => r.account_type === "asset")
    .reduce((s, r) => s + r.net, 0);
  const liabilityTotal = trialRows
    .filter((r) => r.account_type === "liability")
    .reduce((s, r) => s + r.net, 0);
  const equityTotal =
    trialRows
      .filter((r) => r.account_type === "equity")
      .reduce((s, r) => s + r.net, 0) + netIncome;

  function requestSubmitJournal(e: React.FormEvent) {
    e.preventDefault();
    if (!isBalanced) return;
    setConfirmJournalOpen(true);
  }

  async function executeSubmitJournal() {
    setConfirmJournalOpen(false);
    setSaving(true);
    setError(null);
    const res = await fetch("/api/finance/accounting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "journal",
        entry_date: entryDate,
        description,
        lines: lines.map((l) => ({
          account_id: l.account_id,
          debit: Number(l.debit) || 0,
          credit: Number(l.credit) || 0,
        })),
      }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "Gagal memposting jurnal");
      return;
    }
    setShowJournalForm(false);
    setDescription("");
    router.refresh();
  }

  async function reverseJournal(id: string) {
    const reason = window.prompt("Alasan reversal jurnal ini:");
    if (!reason || reason.trim().length < 3) return;
    await fetch("/api/finance/accounting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "reverse", journal_id: id, reason }),
    });
    router.refresh();
  }

  async function addCoa(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const normal_balance =
      coaType === "asset" || coaType === "expense" ? "debit" : "credit";
    const res = await fetch("/api/finance/accounting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "coa",
        code: coaCode,
        name: coaName,
        account_type: coaType,
        normal_balance,
      }),
    });
    setSaving(false);
    if (res.ok) {
      setCoaCode("");
      setCoaName("");
      router.refresh();
    }
  }

  async function closePeriod(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    await fetch("/api/finance/accounting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "close_period", period_code: closePeriodCode }),
    });
    setSaving(false);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Accounting & General Ledger
          </h1>
          <p className="text-sm text-slate-500">
            Double-entry journal (Total Debit = Total Credit), koreksi via
            reversal, Trial Balance, P&L, Balance Sheet & Period Closing
          </p>
        </div>
        {canPost && migrationReady && (
          <button
            onClick={() => setShowJournalForm((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Post Jurnal Baru
          </button>
        )}
      </div>

      {!migrationReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          Jalankan migrasi{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0012_accounting_ledger.sql
          </code>{" "}
          di Supabase SQL Editor terlebih dahulu.
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(
          [
            ["journals", "Jurnal Umum"],
            ["coa", "Chart of Accounts"],
            ["trial", "Trial Balance"],
            ["statements", "P&L & Balance Sheet"],
            ["periods", "Period Closing"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium ${
              tab === k
                ? "bg-slate-900 text-white"
                : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {showJournalForm && (
        <form
          onSubmit={requestSubmitJournal}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-emerald-600" />
              Post Double-Entry Journal
            </h2>
            <button type="button" onClick={() => setShowJournalForm(false)}>
              <X className="h-4 w-4 text-slate-400" />
            </button>
          </div>
          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <DateInputDDMMYY
              required
              value={entryDate}
              onChange={(v) => setEntryDate(v)}
              className="w-full"
            />
            <input
              required
              placeholder="Deskripsi jurnal (misal: Penjualan Tunai)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="sm:col-span-2 rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>

          <div className="space-y-2">
            {lines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <select
                  value={line.account_id}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, account_id: e.target.value } : x
                      )
                    )
                  }
                  className="sm:col-span-2 rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  placeholder="Debit"
                  value={line.debit}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, debit: e.target.value, credit: "" } : x
                      )
                    )
                  }
                  className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  min="0"
                  placeholder="Credit"
                  value={line.credit}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, credit: e.target.value, debit: "" } : x
                      )
                    )
                  }
                  className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                setLines((prev) => [
                  ...prev,
                  { account_id: accounts[0]?.id ?? "", debit: "", credit: "" },
                ])
              }
              className="text-xs font-medium text-emerald-600 hover:underline"
            >
              + Tambah Baris
            </button>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <div className="text-xs space-x-4">
              <span>Debit: <strong>{formatIDR(sumDebit)}</strong></span>
              <span>Credit: <strong>{formatIDR(sumCredit)}</strong></span>
              <span
                className={
                  isBalanced ? "text-emerald-600 font-semibold" : "text-red-600 font-semibold"
                }
              >
                {isBalanced ? "Balanced" : "Unbalanced"}
              </span>
            </div>
            <button
              type="submit"
              disabled={saving || !isBalanced}
              className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium disabled:opacity-50"
            >
              {saving ? "Posting..." : "Post Jurnal"}
            </button>
          </div>
        </form>
      )}

      {tab === "journals" && (
        <div className="space-y-3">
          {journals.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
              Belum ada jurnal akuntansi yang diposting.
            </div>
          ) : (
            journals.map((j) => (
              <div
                key={j.id}
                className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-semibold text-slate-900">
                      {j.journal_code}
                    </span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="text-xs text-slate-500">{formatDate(j.entry_date)}</span>
                    <p className="text-sm font-medium text-slate-800 mt-0.5">
                      {j.description}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                        j.status === "posted"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {j.status}
                    </span>
                    {canPost && j.status === "posted" && (
                      <button
                        onClick={() => reverseJournal(j.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reverse
                      </button>
                    )}
                  </div>
                </div>
                <table className="w-full text-xs">
                  <thead className="text-slate-400 border-b border-slate-100">
                    <tr>
                      <th className="text-left py-1.5">Akun</th>
                      <th className="text-right py-1.5">Debit</th>
                      <th className="text-right py-1.5">Credit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {(j.journal_lines ?? []).map((l) => (
                      <tr key={l.id}>
                        <td className="py-1.5 text-slate-700">
                          {l.chart_of_accounts?.code} — {l.chart_of_accounts?.name}
                        </td>
                        <td className="py-1.5 text-right font-mono">
                          {Number(l.debit) > 0 ? formatIDR(l.debit) : "-"}
                        </td>
                        <td className="py-1.5 text-right font-mono">
                          {Number(l.credit) > 0 ? formatIDR(l.credit) : "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))
          )}
        </div>
      )}

      {tab === "coa" && (
        <div className="space-y-4">
          {canPost && migrationReady && (
            <form
              onSubmit={addCoa}
              className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap gap-2 items-end"
            >
              <input
                required
                placeholder="Kode (6102)"
                value={coaCode}
                onChange={(e) => setCoaCode(e.target.value)}
                className="w-28 rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
              <input
                required
                placeholder="Nama Akun"
                value={coaName}
                onChange={(e) => setCoaName(e.target.value)}
                className="flex-1 min-w-[200px] rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
              <select
                value={coaType}
                onChange={(e) =>
                  setCoaType(e.target.value as CoaAccount["account_type"])
                }
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
              >
                <option value="asset">Asset</option>
                <option value="liability">Liability</option>
                <option value="equity">Equity</option>
                <option value="revenue">Revenue</option>
                <option value="expense">Expense</option>
              </select>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium"
              >
                Tambah Akun
              </button>
            </form>
          )}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="text-left px-5 py-3">Kode</th>
                  <th className="text-left px-5 py-3">Nama Akun</th>
                  <th className="text-left px-5 py-3">Tipe</th>
                  <th className="text-left px-5 py-3">Normal Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accounts.map((a) => (
                  <tr key={a.id}>
                    <td className="px-5 py-2.5 font-mono text-xs font-semibold">
                      {a.code}
                    </td>
                    <td className="px-5 py-2.5 text-sm">{a.name}</td>
                    <td className="px-5 py-2.5 text-xs uppercase text-slate-500">
                      {a.account_type}
                    </td>
                    <td className="px-5 py-2.5 text-xs uppercase text-slate-500">
                      {a.normal_balance}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "trial" && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left px-5 py-3">Akun</th>
                <th className="text-right px-5 py-3">Total Debit</th>
                <th className="text-right px-5 py-3">Total Credit</th>
                <th className="text-right px-5 py-3">Saldo Akhir</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trialRows.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-2.5 text-xs">
                    <span className="font-mono font-semibold mr-2">{r.code}</span>
                    {r.name}
                  </td>
                  <td className="px-5 py-2.5 text-right font-mono text-xs">
                    {formatIDR(r.debit)}
                  </td>
                  <td className="px-5 py-2.5 text-right font-mono text-xs">
                    {formatIDR(r.credit)}
                  </td>
                  <td className="px-5 py-2.5 text-right font-mono text-xs font-semibold">
                    {formatIDR(r.net)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "statements" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Profit & Loss Statement (Laba Rugi)
            </h3>
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">Total Revenue</span>
              <span className="font-mono font-semibold text-emerald-700">
                {formatIDR(revenueTotal)}
              </span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">Total Expenses & COGS</span>
              <span className="font-mono font-semibold text-rose-700">
                {formatIDR(expenseTotal)}
              </span>
            </div>
            <div className="flex justify-between text-sm pt-2 border-t border-slate-100 font-semibold">
              <span>Net Profit / (Loss)</span>
              <span className="font-mono">{formatIDR(netIncome)}</span>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Balance Sheet Summary (Neraca)
            </h3>
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">Total Assets</span>
              <span className="font-mono font-semibold">{formatIDR(assetTotal)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">Total Liabilities</span>
              <span className="font-mono font-semibold">{formatIDR(liabilityTotal)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">Total Equity + Net Income</span>
              <span className="font-mono font-semibold">{formatIDR(equityTotal)}</span>
            </div>
          </div>
        </div>
      )}

      {tab === "periods" && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 max-w-xl">
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Lock className="h-4 w-4 text-slate-700" />
            Accounting Period Closing
          </h3>
          {canPost && migrationReady && (
            <form onSubmit={closePeriod} className="flex gap-2">
              <input
                type="month"
                value={closePeriodCode}
                onChange={(e) => setClosePeriodCode(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium"
              >
                Tutup Periode
              </button>
            </form>
          )}
          <div className="divide-y divide-slate-100">
            {periods.map((p) => (
              <div key={p.id} className="py-2 flex justify-between text-xs">
                <span className="font-mono font-semibold">{p.period_code}</span>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                  {p.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      <ConfirmActionDialog
        open={confirmJournalOpen}
        onCancel={() => setConfirmJournalOpen(false)}
        onConfirm={executeSubmitJournal}
        loading={saving}
        title="Post Jurnal Double-Entry?"
        description={`Post jurnal "${description}" tanggal ${formatDate(entryDate)} senilai ${formatIDR(sumDebit)}?`}
        confirmLabel="Ya, Post Jurnal"
      />
    </div>
  );
}
