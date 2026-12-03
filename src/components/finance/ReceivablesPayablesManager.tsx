"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { formatIDR } from "@/lib/core/format";

interface AccountOption {
  id: string;
  name: string;
}

interface LedgerPartyItem {
  id: string;
  code: string;
  party_name: string;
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

  const totalOutstanding = items.reduce(
    (s, x) => s + Math.max(0, Number(x.total_amount) - Number(x.paid_amount)),
    0
  );

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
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
    setSaving(false);
    if (res.ok) {
      setShowNew(false);
      setPartyName("");
      setTotalAmount("");
      router.refresh();
    }
  }

  async function handlePay(e: React.FormEvent) {
    e.preventDefault();
    if (!payingItem) return;
    setSaving(true);
    const payload = isAR
      ? {
          receivable_id: payingItem.id,
          account_id: payAccountId || null,
          payment_date: payDate,
          amount: Number(payAmount),
          reference_no: payRef || null,
        }
      : {
          payable_id: payingItem.id,
          account_id: payAccountId || null,
          payment_date: payDate,
          amount: Number(payAmount),
          reference_no: payRef || null,
        };
    const res = await fetch(endpoint, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    setSaving(false);
    if (res.ok) {
      setPayingItem(null);
      setPayAmount("");
      router.refresh();
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            {isAR ? "Accounts Receivable (Piutang)" : "Accounts Payable (Hutang)"}
          </h1>
          <p className="text-sm text-slate-500">
            {isAR
              ? "Invoice pelanggan, sisa piutang, jatuh tempo, dan riwayat pembayaran bertahap"
              : "Tagihan supplier, sisa hutang, jatuh tempo, dan riwayat pembayaran"}
          </p>
        </div>
        {canWrite && migrationReady && (
          <button
            onClick={() => setShowNew((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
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
            supabase/migrations/0010_finance_foundation.sql
          </code>{" "}
          di Supabase SQL Editor terlebih dahulu.
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <p className="text-xs font-medium text-slate-500">
          {isAR ? "Total Sisa Piutang (Outstanding AR)" : "Total Sisa Hutang (Outstanding AP)"}
        </p>
        <p className="text-2xl font-semibold text-slate-900 mt-1">
          {formatIDR(totalOutstanding)}
        </p>
      </div>

      {showNew && (
        <form
          onSubmit={handleCreate}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              {isAR ? "Invoice Baru" : "Tagihan Supplier Baru"}
            </h2>
            <button type="button" onClick={() => setShowNew(false)}>
              <X className="h-4 w-4 text-slate-400" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              placeholder={isAR ? "Nama Customer" : "Nama Supplier"}
              value={partyName}
              onChange={(e) => setPartyName(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              placeholder="Kontak (opsional)"
              value={partyContact}
              onChange={(e) => setPartyContact(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              type="number"
              required
              min="1"
              placeholder="Total Tagihan (IDR)"
              value={totalAmount}
              onChange={(e) => setTotalAmount(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Tanggal Terbit</label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Jatuh Tempo</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Catatan</label>
              <input
                placeholder="Catatan"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium"
            >
              {saving ? "Menyimpan..." : "Simpan"}
            </button>
          </div>
        </form>
      )}

      {payingItem && (
        <form
          onSubmit={handlePay}
          className="bg-white rounded-xl border border-emerald-200 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Catat Pembayaran: {payingItem.code} ({payingItem.party_name})
            </h2>
            <button type="button" onClick={() => setPayingItem(null)}>
              <X className="h-4 w-4 text-slate-400" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="number"
              required
              min="1"
              max={Number(payingItem.total_amount) - Number(payingItem.paid_amount)}
              placeholder="Nominal Bayar"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <select
              value={payAccountId}
              onChange={(e) => setPayAccountId(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              placeholder="No. Referensi Transfer"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium"
            >
              {saving ? "Memproses..." : "Simpan Pembayaran"}
            </button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left px-5 py-3">Kode</th>
                <th className="text-left px-5 py-3">{isAR ? "Customer" : "Supplier"}</th>
                <th className="text-left px-5 py-3">Jatuh Tempo</th>
                <th className="text-right px-5 py-3">Total</th>
                <th className="text-right px-5 py-3">Terbayar</th>
                <th className="text-right px-5 py-3">Sisa</th>
                <th className="text-left px-5 py-3">Status</th>
                <th className="text-right px-5 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-slate-500">
                    Belum ada data.
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const remaining =
                    Number(item.total_amount) - Number(item.paid_amount);
                  return (
                    <tr key={item.id}>
                      <td className="px-5 py-3 font-mono text-xs font-semibold">
                        {item.code}
                      </td>
                      <td className="px-5 py-3 text-sm font-medium text-slate-900">
                        {item.party_name}
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-500">
                        {item.due_date}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs">
                        {formatIDR(item.total_amount)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs text-emerald-700">
                        {formatIDR(item.paid_amount)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs font-semibold">
                        {formatIDR(remaining)}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                            item.status === "paid"
                              ? "bg-emerald-50 text-emerald-700"
                              : item.status === "partial"
                              ? "bg-amber-50 text-amber-700"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        {canWrite && remaining > 0 && (
                          <button
                            onClick={() => {
                              setPayingItem(item);
                              setPayAmount(String(remaining));
                            }}
                            className="text-xs font-medium px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50"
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
    </div>
  );
}
