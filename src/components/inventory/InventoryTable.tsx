"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, Printer, Search } from "lucide-react";
import type { InventoryItem } from "@/types/domain";

type StockFilter = "all" | "ready" | "low" | "out";
const PAGE_SIZE = 50;

function getStockStatus(qty: number, threshold: number): "ready" | "low" | "out" {
  if (qty <= 0) return "out";
  if (qty <= threshold) return "low";
  return "ready";
}

export function InventoryTable({ items }: { items: InventoryItem[] }) {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [filter, setFilter] = useState<StockFilter>("all");
  const [currentPage, setCurrentPage] = useState(1);

  // Reset page when search/filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [deferredQuery, filter]);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return items.filter((item) => {
      const matchesSearch =
        !q ||
        item.sku.toLowerCase().includes(q) ||
        item.product.name.toLowerCase().includes(q) ||
        item.color.toLowerCase().includes(q) ||
        item.size.toLowerCase().includes(q);

      if (!matchesSearch) return false;

      if (filter === "all") return true;
      return getStockStatus(item.available_qty, item.min_stock_threshold) === filter;
    });
  }, [items, deferredQuery, filter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginatedItems = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  function handleExportCsv() {
    const header = ["SKU", "Produk", "Warna", "Size", "Available Qty", "Min Threshold", "Status"];
    const rows = filtered.map((item) => {
      const status = getStockStatus(item.available_qty, item.min_stock_threshold);
      const statusLabel =
        status === "out" ? "Out of Stock" : status === "low" ? "Low Stock" : "Ready";
      return [
        item.sku,
        `"${item.product.name.replace(/"/g, '""')}"`,
        item.color,
        item.size,
        String(item.available_qty),
        String(item.min_stock_threshold),
        statusLabel,
      ].join(",");
    });

    const csv = [header.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `inventory-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Inventory</h1>
          <p className="text-sm text-slate-500">
            Pusat data stok real-time seluruh SKU aktif
          </p>
        </div>
        <button
          onClick={handleExportCsv}
          disabled={filtered.length === 0}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          Export CSV
        </button>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cari SKU, nama produk, warna, atau size..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
        </div>

        <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg p-1">
          {(
            [
              { key: "all", label: "Semua" },
              { key: "ready", label: "Ready" },
              { key: "low", label: "Low Stock" },
              { key: "out", label: "Habis" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              onClick={() => setFilter(tab.key)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                filter === tab.key
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left font-medium px-5 py-3">SKU</th>
                <th className="text-left font-medium px-5 py-3">Produk</th>
                <th className="text-left font-medium px-5 py-3">Varian</th>
                <th className="text-right font-medium px-5 py-3">Available</th>
                <th className="text-left font-medium px-5 py-3">Status</th>
                <th className="text-right font-medium px-5 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-5 py-10 text-center text-slate-500"
                  >
                    Tidak ada data SKU yang sesuai filter.
                  </td>
                </tr>
              ) : (
                paginatedItems.map((item) => {
                  const status = getStockStatus(
                    item.available_qty,
                    item.min_stock_threshold
                  );

                  return (
                    <tr key={item.variant_id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-900">
                        <Link
                          href={`/inventory/${encodeURIComponent(item.sku)}`}
                          className="hover:underline"
                        >
                          {item.sku}
                        </Link>
                      </td>
                      <td className="px-5 py-3.5 text-slate-900 font-medium">
                        {item.product.name}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600">
                        {item.color} / {item.size}
                      </td>
                      <td className="px-5 py-3.5 text-right font-semibold text-slate-900">
                        {item.available_qty} pcs
                      </td>
                      <td className="px-5 py-3.5">
                        {status === "out" && (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-700">
                            Out of Stock
                          </span>
                        )}
                        {status === "low" && (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700">
                            Low Stock
                          </span>
                        )}
                        {status === "ready" && (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700">
                            Ready
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right space-x-2">
                        <Link
                          href={`/inventory/${encodeURIComponent(item.sku)}`}
                          className="text-xs font-medium text-slate-700 hover:text-slate-900 px-2.5 py-1 rounded border border-slate-200"
                        >
                          Detail
                        </Link>
                        <Link
                          href={`/products/qr-labels?sku=${encodeURIComponent(
                            item.sku
                          )}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 px-2.5 py-1 rounded border border-slate-200"
                        >
                          <Printer className="h-3 w-3" />
                          QR
                        </Link>
                      </td>
                    </tr>
                  );
                })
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
              {filtered.length} SKU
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
    </div>
  );
}
