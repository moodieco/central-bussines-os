"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Plus, X } from "lucide-react";
import { formatIDR } from "@/lib/core/format";

interface AccountOption {
  id: string;
  code: string;
  name: string;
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
  account?: { name: string; code: string } | null;
  dest?: { name: string; code: string } | null;
}

export function FinanceTransactionsManager({
  transactions,
  accounts,
  canWrite,
  canApprove,
  migrationReady,
}: {
  transactions: TransactionRow[];
  accounts: AccountOption[];
  canWrite: boolean;
  canApprove: boolean;
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [showForm, setShowForm] = useState(false);
  const [type, setType] = useState("expense");
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [destId, setDestId] = useState("");
  const [category, setCategory] = useState("Operasional");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [counterparty, setCounterparty] = useState("");
  const [description, setDescription] = useState("");
  const [attachmentName, setAttachmentName] = useState("");
  const [autoApprove, setAutoApprove] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await fetch("/api/finance/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        idempotency_key: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type,
        account_id: accountId,
        destination_account_id: type === "transfer" ? destId || null : null,
        category,
        amount: Number(amount),
        transaction_date: date,
        counterparty_name: counterparty || null,
        description: description || null,
        attachment_name: attachmentName || null,
        auto_approve: canApprove && autoApprove,
      }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "Gagal menyimpan transaksi");
      return;
    }
    setShowForm(false);
    setAmount("");
    setDescription("");
    router.refresh();
  }

  async function handleApproval(id: string, action: "approve" | "reject") {
    await fetch("/api/finance/transactions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action }),
    });
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Finance Transactions
          </h1>
          <p className="text-sm text-slate-500">
            Pencatatan pemasukan, pengeluaran, transfer antar kas/bank, refund,
            pembayaran supplier & penerimaan customer
          </p>
        </div>
        {canWrite && migrationReady && accounts.length > 0 && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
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
            supabase/migrations/0010_finance_foundation.sql
          </code>{" "}
          di Supabase SQL Editor terlebih dahulu.
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Transaksi Baru
            </h2>
            <button type="button" onClick={() => setShowForm(false)}>
              <X className="h-4 w-4 text-slate-400" />
            </button>
          </div>
          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="income">Income (Pemasukan)</option>
              <option value="expense">Expense (Pengeluaran)</option>
              <option value="transfer">Transfer Antar Kas/Bank</option>
              <option value="refund">Refund</option>
              <option value="supplier_payment">Supplier Payment</option>
              <option value="customer_receipt">Customer Receipt</option>
            </select>
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.code})
                </option>
              ))}
            </select>
            {type === "transfer" ? (
              <select
                required
                value={destId}
                onChange={(e) => setDestId(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">-- Akun Tujuan --</option>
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
                placeholder="Kategori (Penjualan, Gaji, Bahan Baku)"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            )}
            <input
              type="number"
              required
              min="1"
              placeholder="Nominal (IDR)"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              placeholder="Pihak Terkait (Supplier / Customer)"
              value={counterparty}
              onChange={(e) => setCounterparty(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              placeholder="Deskripsi / Keterangan"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              placeholder="Nama Lampiran / No. Bukti (opsional)"
              value={attachmentName}
              onChange={(e) => setAttachmentName(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex items-center justify-between pt-2">
            {canApprove ? (
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={autoApprove}
                  onChange={(e) => setAutoApprove(e.target.checked)}
                />
                Langsung Approve & update saldo kas
              </label>
            ) : (
              <span className="text-xs text-slate-400">
                Menunggu approval Finance Manager / Owner
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium"
            >
              {saving ? "Menyimpan..." : "Simpan Transaksi"}
            </button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left px-5 py-3">Kode / Tanggal</th>
                <th className="text-left px-5 py-3">Tipe & Kategori</th>
                <th className="text-left px-5 py-3">Akun</th>
                <th className="text-left px-5 py-3">Pihak / Keterangan</th>
                <th className="text-right px-5 py-3">Nominal</th>
                <th className="text-left px-5 py-3">Status</th>
                <th className="text-right px-5 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-slate-500">
                    Belum ada transaksi keuangan.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="px-5 py-3">
                      <p className="text-xs font-mono font-semibold text-slate-900">
                        {tx.transaction_code}
                      </p>
                      <p className="text-xs text-slate-400">{tx.transaction_date}</p>
                    </td>
                    <td className="px-5 py-3">
                      <span className="text-xs font-medium uppercase text-slate-700">
                        {tx.type.replace("_", " ")}
                      </span>
                      <p className="text-xs text-slate-400">{tx.category}</p>
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-700">
                      {tx.account?.name ?? "-"}
                      {tx.dest ? ` -> ${tx.dest.name}` : ""}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600">
                      <p className="font-medium text-slate-800">
                        {tx.counterparty_name ?? "-"}
                      </p>
                      {tx.description && (
                        <p className="text-slate-400 truncate max-w-xs">
                          {tx.description}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right font-mono font-semibold text-slate-900">
                      {formatIDR(tx.amount)}
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          tx.approval_status === "approved"
                            ? "bg-emerald-50 text-emerald-700"
                            : tx.approval_status === "rejected"
                            ? "bg-red-50 text-red-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {tx.approval_status}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right">
                      {canApprove && tx.approval_status === "pending" && (
                        <div className="inline-flex gap-1">
                          <button
                            onClick={() => handleApproval(tx.id, "approve")}
                            className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            title="Approve"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleApproval(tx.id, "reject")}
                            className="p-1.5 rounded-lg bg-red-50 text-red-700 hover:bg-red-100"
                            title="Reject"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
