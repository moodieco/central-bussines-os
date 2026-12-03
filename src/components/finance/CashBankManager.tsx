"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Landmark, Plus, Scale, Wallet, X } from "lucide-react";
import { formatIDR } from "@/lib/core/format";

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

export function CashBankManager({
  accounts,
  reconciliations,
  canWrite,
  migrationReady,
}: {
  accounts: FinanceAccount[];
  reconciliations: ReconRow[];
  canWrite: boolean;
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [showNew, setShowNew] = useState(false);
  const [showRecon, setShowRecon] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState<"bank" | "cash" | "petty_cash">("bank");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [openingBalance, setOpeningBalance] = useState("0");

  const [reconAccountId, setReconAccountId] = useState(accounts[0]?.id ?? "");
  const [reconDate, setReconDate] = useState(new Date().toISOString().slice(0, 10));
  const [reconBalance, setReconBalance] = useState("0");
  const [reconNotes, setReconNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const totalCash = accounts.reduce(
    (sum, a) => sum + Number(a.current_balance ?? 0),
    0
  );

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await fetch("/api/finance/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        name,
        account_type: accountType,
        bank_name: bankName || null,
        account_number: accountNumber || null,
        opening_balance: Number(openingBalance) || 0,
      }),
    });
    setSaving(false);
    if (res.ok) {
      setShowNew(false);
      setCode("");
      setName("");
      router.refresh();
    }
  }

  async function handleReconcile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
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
    setSaving(false);
    if (res.ok) {
      setShowRecon(false);
      setReconNotes("");
      router.refresh();
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Cash & Bank</h1>
          <p className="text-sm text-slate-500">
            Rekening bank, kas utama, petty cash, dan rekonsiliasi saldo
          </p>
        </div>
        {canWrite && migrationReady && (
          <div className="flex gap-2">
            <button
              onClick={() => setShowRecon((v) => !v)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Scale className="h-4 w-4" />
              Rekonsiliasi Bank
            </button>
            <button
              onClick={() => setShowNew((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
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
            supabase/migrations/0010_finance_foundation.sql
          </code>{" "}
          di Supabase SQL Editor untuk mengaktifkan modul Kas & Bank.
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <p className="text-xs font-medium text-slate-500">Total Posisi Kas & Bank</p>
        <p className="text-3xl font-semibold text-slate-900 mt-1">
          {formatIDR(totalCash)}
        </p>
      </div>

      {showNew && (
        <form
          onSubmit={handleCreateAccount}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Akun Kas / Bank Baru
            </h2>
            <button type="button" onClick={() => setShowNew(false)}>
              <X className="h-4 w-4 text-slate-400" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              placeholder="Kode (ACC-MDR-01)"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Nama Akun (Mandiri Giro)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <select
              value={accountType}
              onChange={(e) =>
                setAccountType(e.target.value as "bank" | "cash" | "petty_cash")
              }
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="bank">Bank Account</option>
              <option value="cash">Cash Account</option>
              <option value="petty_cash">Petty Cash</option>
            </select>
            <input
              placeholder="Nama Bank (opsional)"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              placeholder="No. Rekening (opsional)"
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              type="number"
              min="0"
              placeholder="Saldo Awal"
              value={openingBalance}
              onChange={(e) => setOpeningBalance(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium"
            >
              {saving ? "Menyimpan..." : "Simpan Akun"}
            </button>
          </div>
        </form>
      )}

      {showRecon && (
        <form
          onSubmit={handleReconcile}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Rekonsiliasi Saldo Bank
            </h2>
            <button type="button" onClick={() => setShowRecon(false)}>
              <X className="h-4 w-4 text-slate-400" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={reconAccountId}
              onChange={(e) => setReconAccountId(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({formatIDR(a.current_balance)})
                </option>
              ))}
            </select>
            <input
              type="date"
              value={reconDate}
              onChange={(e) => setReconDate(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              type="number"
              required
              placeholder="Saldo Rekening Koran"
              value={reconBalance}
              onChange={(e) => setReconBalance(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              placeholder="Catatan"
              value={reconNotes}
              onChange={(e) => setReconNotes(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium"
            >
              Simpan Rekonsiliasi
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {accounts.map((acc) => (
          <div
            key={acc.id}
            className="bg-white rounded-xl border border-slate-200 p-5 space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono text-slate-400">{acc.code}</span>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 uppercase">
                {acc.account_type.replace("_", " ")}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {acc.account_type === "bank" ? (
                <Landmark className="h-4 w-4 text-emerald-600" />
              ) : (
                <Wallet className="h-4 w-4 text-emerald-600" />
              )}
              <h3 className="font-semibold text-slate-900">{acc.name}</h3>
            </div>
            {acc.bank_name && (
              <p className="text-xs text-slate-500">
                {acc.bank_name} {acc.account_number ? `· ${acc.account_number}` : ""}
              </p>
            )}
            <p className="text-xl font-semibold text-slate-900 pt-2">
              {formatIDR(acc.current_balance)}
            </p>
          </div>
        ))}
      </div>

      {reconciliations.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Riwayat Rekonsiliasi Bank
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="text-left px-5 py-2.5">Tanggal</th>
                  <th className="text-left px-5 py-2.5">Akun</th>
                  <th className="text-right px-5 py-2.5">Saldo Sistem</th>
                  <th className="text-right px-5 py-2.5">Saldo Bank</th>
                  <th className="text-right px-5 py-2.5">Selisih</th>
                  <th className="text-left px-5 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reconciliations.map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-2.5 text-xs">{r.statement_date}</td>
                    <td className="px-5 py-2.5 text-xs font-medium">
                      {r.finance_accounts?.name ?? "-"}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-right">
                      {formatIDR(r.system_balance)}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-right">
                      {formatIDR(r.statement_balance)}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-right font-mono">
                      {formatIDR(r.difference)}
                    </td>
                    <td className="px-5 py-2.5 text-xs">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          r.status === "matched"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
