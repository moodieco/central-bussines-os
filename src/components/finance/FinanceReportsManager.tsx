"use client";

import { useState } from "react";
import { Download, Printer } from "lucide-react";
import { formatDate, formatIDR, sanitizeCsvCell } from "@/lib/core/format";

interface TxSummary {
  transaction_code: string;
  transaction_date: string;
  type: string;
  category: string;
  amount: number;
  approval_status: string;
}

interface BatchSummary {
  batch_code: string;
  sku: string;
  source_type: string;
  remaining_qty: number;
  unit_cost: number;
}

interface HppSummary {
  sku: string;
  version_no: number;
  cost_type: string;
  unit_cost: number;
  effective_date: string;
  change_reason: string;
}

export function FinanceReportsManager({
  transactions,
  batches,
  hppHistory,
}: {
  transactions: TxSummary[];
  batches: BatchSummary[];
  hppHistory: HppSummary[];
}) {
  const [reportTab, setReportTab] = useState<
    "pnl" | "transactions" | "valuation" | "hpp"
  >("pnl");

  const revenue = transactions
    .filter(
      (t) =>
        t.approval_status === "approved" &&
        (t.type === "income" || t.type === "customer_receipt")
    )
    .reduce((s, t) => s + Number(t.amount), 0);
  const expenses = transactions
    .filter(
      (t) =>
        t.approval_status === "approved" &&
        (t.type === "expense" ||
          t.type === "refund" ||
          t.type === "supplier_payment")
    )
    .reduce((s, t) => s + Number(t.amount), 0);
  const netProfit = revenue - expenses;
  const totalInvValue = batches.reduce(
    (s, b) => s + Number(b.remaining_qty) * Number(b.unit_cost),
    0
  );

  function exportCsv() {
    let headers: string[] = [];
    let rows: (string | number)[][] = [];
    let filename = "finance-report.csv";

    if (reportTab === "transactions") {
      filename = "finance-transactions.csv";
      headers = ["Code", "Date", "Type", "Category", "Amount", "Status"];
      rows = transactions.map((t) => [
        t.transaction_code,
        t.transaction_date,
        t.type,
        t.category,
        t.amount,
        t.approval_status,
      ]);
    } else if (reportTab === "valuation") {
      filename = "inventory-valuation.csv";
      headers = ["Batch Code", "SKU", "Source", "Remaining Qty", "Unit Cost", "Total Value"];
      rows = batches.map((b) => [
        b.batch_code,
        b.sku,
        b.source_type,
        b.remaining_qty,
        b.unit_cost,
        Number(b.remaining_qty) * Number(b.unit_cost),
      ]);
    } else if (reportTab === "hpp") {
      filename = "hpp-history.csv";
      headers = ["SKU", "Version", "Cost Type", "Unit Cost", "Effective Date", "Reason"];
      rows = hppHistory.map((h) => [
        h.sku,
        h.version_no,
        h.cost_type,
        h.unit_cost,
        h.effective_date,
        h.change_reason,
      ]);
    } else {
      filename = "profit-and-loss.csv";
      headers = ["Item", "Amount"];
      rows = [
        ["Revenue (Approved)", revenue],
        ["Expenses (Approved)", expenses],
        ["Net Profit", netProfit],
        ["Inventory Asset Value", totalInvValue],
      ];
    }

    const csv = [headers, ...rows]
      .map((r) => r.map((c) => sanitizeCsvCell(c)).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Finance Reports
          </h1>
          <p className="text-sm text-slate-500">
            Laporan keuangan, transaksi, valuasi persediaan, riwayat HPP, dan
            Laba Rugi dengan ekspor CSV & cetak
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={exportCsv}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 no-print">
        {(
          [
            ["pnl", "Profit & Loss"],
            ["transactions", "Transaction Report"],
            ["valuation", "Inventory Valuation Report"],
            ["hpp", "HPP History Report"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setReportTab(k)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium ${
              reportTab === k
                ? "bg-slate-900 text-white"
                : "bg-white border border-slate-200 text-slate-600"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {reportTab === "pnl" && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4 max-w-2xl">
          <h2 className="text-base font-semibold text-slate-900">
            Profit & Loss Summary
          </h2>
          <div className="divide-y divide-slate-100 text-sm">
            <div className="py-3 flex justify-between">
              <span className="text-slate-600">Total Revenue (Approved)</span>
              <span className="font-mono font-semibold text-emerald-700">
                {formatIDR(revenue)}
              </span>
            </div>
            <div className="py-3 flex justify-between">
              <span className="text-slate-600">Total Expenses (Approved)</span>
              <span className="font-mono font-semibold text-rose-700">
                {formatIDR(expenses)}
              </span>
            </div>
            <div className="py-3 flex justify-between font-semibold text-base">
              <span>Net Profit</span>
              <span className="font-mono">{formatIDR(netProfit)}</span>
            </div>
            <div className="py-3 flex justify-between text-xs text-slate-500">
              <span>Total Remaining Inventory Asset Value</span>
              <span className="font-mono font-semibold text-slate-700">
                {formatIDR(totalInvValue)}
              </span>
            </div>
          </div>
        </div>
      )}

      {reportTab === "transactions" && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left px-5 py-2.5">Kode</th>
                <th className="text-left px-5 py-2.5">Tanggal</th>
                <th className="text-left px-5 py-2.5">Tipe</th>
                <th className="text-left px-5 py-2.5">Kategori</th>
                <th className="text-right px-5 py-2.5">Nominal</th>
                <th className="text-left px-5 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transactions.map((t) => (
                <tr key={t.transaction_code}>
                  <td className="px-5 py-2.5 font-mono text-xs">{t.transaction_code}</td>
                  <td className="px-5 py-2.5 text-xs whitespace-nowrap">{formatDate(t.transaction_date)}</td>
                  <td className="px-5 py-2.5 text-xs uppercase">{t.type}</td>
                  <td className="px-5 py-2.5 text-xs">{t.category}</td>
                  <td className="px-5 py-2.5 text-right font-mono text-xs">
                    {formatIDR(t.amount)}
                  </td>
                  <td className="px-5 py-2.5 text-xs">{t.approval_status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {reportTab === "valuation" && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left px-5 py-2.5">Batch</th>
                <th className="text-left px-5 py-2.5">SKU</th>
                <th className="text-left px-5 py-2.5">Sumber</th>
                <th className="text-right px-5 py-2.5">Sisa Qty</th>
                <th className="text-right px-5 py-2.5">Unit Cost</th>
                <th className="text-right px-5 py-2.5">Total Nilai</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batches.map((b) => (
                <tr key={b.batch_code}>
                  <td className="px-5 py-2.5 font-mono text-xs">{b.batch_code}</td>
                  <td className="px-5 py-2.5 font-mono text-xs">{b.sku}</td>
                  <td className="px-5 py-2.5 text-xs">{b.source_type}</td>
                  <td className="px-5 py-2.5 text-right font-mono text-xs">
                    {b.remaining_qty}
                  </td>
                  <td className="px-5 py-2.5 text-right font-mono text-xs">
                    {formatIDR(b.unit_cost)}
                  </td>
                  <td className="px-5 py-2.5 text-right font-mono text-xs font-semibold">
                    {formatIDR(Number(b.remaining_qty) * Number(b.unit_cost))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {reportTab === "hpp" && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left px-5 py-2.5">SKU</th>
                <th className="text-left px-5 py-2.5">Versi</th>
                <th className="text-left px-5 py-2.5">Basis</th>
                <th className="text-right px-5 py-2.5">HPP / Unit</th>
                <th className="text-left px-5 py-2.5">Efektif</th>
                <th className="text-left px-5 py-2.5">Alasan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {hppHistory.map((h, i) => (
                <tr key={`${h.sku}-${h.version_no}-${i}`}>
                  <td className="px-5 py-2.5 font-mono text-xs">{h.sku}</td>
                  <td className="px-5 py-2.5 font-mono text-xs">v{h.version_no}</td>
                  <td className="px-5 py-2.5 text-xs">{h.cost_type}</td>
                  <td className="px-5 py-2.5 text-right font-mono text-xs font-semibold">
                    {formatIDR(h.unit_cost)}
                  </td>
                  <td className="px-5 py-2.5 text-xs whitespace-nowrap">{formatDate(h.effective_date)}</td>
                  <td className="px-5 py-2.5 text-xs">{h.change_reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
