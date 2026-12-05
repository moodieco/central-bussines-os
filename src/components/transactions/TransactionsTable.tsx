"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, Search, X } from "lucide-react";
import { formatDateTime } from "@/lib/core/format";

export interface TransactionRow {
  id: string;
  movement_code: string;
  type: string;
  quantity_delta: number;
  stock_before: number;
  stock_after: number;
  reference_type: string;
  notes: string | null;
  created_at: string;
  sku: string;
  product_name: string;
  variant_label: string;
  user_name: string;
  session_code: string | null;
}

const PAGE_SIZE = 50;

export function TransactionsTable({ rows }: { rows: TransactionRow[] }) {
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [typeFilter, setTypeFilter] = useState<string>("ALL");
  const [selected, setSelected] = useState<TransactionRow | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  // Reset page when search/filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearch, typeFilter]);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (typeFilter !== "ALL" && r.type !== typeFilter) return false;
      if (!q) return true;
      return (
        r.sku.toLowerCase().includes(q) ||
        r.movement_code.toLowerCase().includes(q) ||
        r.product_name.toLowerCase().includes(q) ||
        r.user_name.toLowerCase().includes(q) ||
        (r.session_code ?? "").toLowerCase().includes(q)
      );
    });
  }, [rows, deferredSearch, typeFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginatedRows = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  function exportCsv() {
    const header = [
      "Timestamp",
      "Movement Code",
      "Type",
      "SKU",
      "Product",
      "Qty Delta",
      "Stock Before",
      "Stock After",
      "User",
      "Session",
    ];
    const csvRows = filtered.map((r) =>
      [
        r.created_at,
        r.movement_code,
        r.type,
        r.sku,
        `"${r.product_name.replace(/"/g, '""')}"`,
        String(r.quantity_delta),
        String(r.stock_before),
        String(r.stock_after),
        `"${r.user_name.replace(/"/g, '""')}"`,
        r.session_code ?? "",
      ].join(",")
    );
    const blob = new Blob([[header.join(","), ...csvRows].join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `stock-movements-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Transactions &amp; Stock Ledger
          </h1>
          <p className="text-sm text-slate-500">
            Jejak histori perubahan stok yang permanen dan dapat diaudit
          </p>
        </div>
        <button
          onClick={exportCsv}
          disabled={filtered.length === 0}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          Export CSV
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cari SKU, kode transaksi, user, atau session..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
        </div>
        <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg p-1">
          {[
            { key: "ALL", label: "Semua" },
            { key: "IN", label: "Stock In" },
            { key: "OUT", label: "Stock Out" },
            { key: "ADJUSTMENT", label: "Adjustment" },
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setTypeFilter(tab.key)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                typeFilter === tab.key
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left font-medium px-5 py-3">Waktu</th>
                <th className="text-left font-medium px-5 py-3">Tipe</th>
                <th className="text-left font-medium px-5 py-3">SKU</th>
                <th className="text-right font-medium px-5 py-3">Qty</th>
                <th className="text-right font-medium px-5 py-3">Stok</th>
                <th className="text-left font-medium px-5 py-3">User</th>
                <th className="text-left font-medium px-5 py-3">Referensi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-slate-500">
                    Belum ada transaksi pergerakan stok.
                  </td>
                </tr>
              ) : (
                paginatedRows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setSelected(row)}
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="px-5 py-3 text-xs text-muted-foreground whitespace-nowrap tabular-nums">
                      {formatDateTime(row.created_at)}
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          row.type === "IN"
                            ? "bg-emerald-50 text-emerald-700"
                            : row.type === "OUT"
                            ? "bg-amber-50 text-amber-700"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {row.type}
                      </span>
                    </td>
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900">
                      <Link
                        href={`/inventory/${encodeURIComponent(row.sku)}`}
                        onClick={(e) => e.stopPropagation()}
                        className="hover:underline"
                      >
                        {row.sku}
                      </Link>
                    </td>
                    <td
                      className={`px-5 py-3 text-right font-semibold ${
                        row.quantity_delta >= 0
                          ? "text-emerald-600"
                          : "text-amber-600"
                      }`}
                    >
                      {row.quantity_delta >= 0
                        ? `+${row.quantity_delta}`
                        : row.quantity_delta}
                    </td>
                    <td className="px-5 py-3 text-right text-xs text-slate-600 whitespace-nowrap">
                      {row.stock_before} → {row.stock_after}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-700">
                      {row.user_name}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-slate-500">
                      {row.session_code ?? row.movement_code}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {filtered.length > PAGE_SIZE && (
          <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3">
            <p className="text-xs text-slate-500">
              Menampilkan {(currentPage - 1) * PAGE_SIZE + 1}–
              {Math.min(currentPage * PAGE_SIZE, filtered.length)} dari{" "}
              {filtered.length} transaksi
            </p>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="text-xs font-medium text-slate-700 px-2">
                {currentPage} / {totalPages}
              </span>
              <button
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Transaction Detail Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Detail Transaksi
              </h3>
              <button
                onClick={() => setSelected(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-y-2.5 text-sm">
              <dt className="text-slate-500">Movement Code</dt>
              <dd className="font-mono text-xs font-semibold text-slate-900 text-right">
                {selected.movement_code}
              </dd>

              <dt className="text-slate-500">Tipe</dt>
              <dd className="font-medium text-slate-900 text-right">
                {selected.type}
              </dd>

              <dt className="text-slate-500">SKU</dt>
              <dd className="font-mono font-semibold text-slate-900 text-right">
                {selected.sku}
              </dd>

              <dt className="text-slate-500">Produk</dt>
              <dd className="text-slate-900 text-right">
                {selected.product_name} ({selected.variant_label})
              </dd>

              <dt className="text-slate-500">Perubahan Qty</dt>
              <dd className="font-semibold text-slate-900 text-right">
                {selected.quantity_delta >= 0
                  ? `+${selected.quantity_delta}`
                  : selected.quantity_delta}{" "}
                pcs
              </dd>

              <dt className="text-slate-500">Stok Sebelum → Sesudah</dt>
              <dd className="text-slate-900 text-right">
                {selected.stock_before} → {selected.stock_after} pcs
              </dd>

              <dt className="text-slate-500">User</dt>
              <dd className="text-slate-900 text-right">{selected.user_name}</dd>

              {selected.session_code && (
                <>
                  <dt className="text-slate-500">Session ID</dt>
                  <dd className="font-mono text-xs text-slate-900 text-right">
                    {selected.session_code}
                  </dd>
                </>
              )}

              <dt className="text-muted-foreground">Waktu</dt>
              <dd className="text-xs text-foreground text-right tabular-nums">
                {formatDateTime(selected.created_at)}
              </dd>
            </dl>

            {selected.notes && (
              <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                <strong>Catatan:</strong> {selected.notes}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
