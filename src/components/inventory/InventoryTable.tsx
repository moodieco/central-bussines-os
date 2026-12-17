"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight, Download, Printer, Search } from "lucide-react";
import type { InventoryItem } from "@/types/domain";
import { sanitizeCsvCell } from "@/lib/core/format";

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
  const [collapsedProducts, setCollapsedProducts] = useState<Set<string>>(new Set());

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

  const groupedProducts = useMemo(() => {
    const map = new Map<string, { productName: string; productCode: string; totalQty: number; items: InventoryItem[] }>();
    for (const item of filtered) {
      const key = item.product.name || item.product.product_code || item.variant_id;
      const cur = map.get(key) ?? {
        productName: item.product.name,
        productCode: item.product.product_code,
        totalQty: 0,
        items: [],
      };
      cur.totalQty += Number(item.available_qty ?? 0);
      cur.items.push(item);
      map.set(key, cur);
    }
    return Array.from(map.values());
  }, [filtered]);

  function toggleProduct(key: string) {
    setCollapsedProducts((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginatedItems = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  function handleExportCsv() {
    const header = ["SKU", "Produk", "Warna", "Size", "Available Qty", "Min Threshold", "Status"];
    const rows = filtered.map((item) => {
      const status = getStockStatus(item.available_qty, item.min_stock_threshold);
      const statusLabel = status === "out" ? "Out of Stock" : status === "low" ? "Low Stock" : "Ready";
      return [
        item.sku,
        item.product.name,
        item.color,
        item.size,
        String(item.available_qty),
        String(item.min_stock_threshold),
        statusLabel,
      ]
        .map((c) => sanitizeCsvCell(c))
        .join(",");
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
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">Inventory</h1>
          <p className="text-sm text-slate-500">Pusat data stok real-time seluruh SKU aktif</p>
        </div>
        <div className="flex items-center gap-2">
          {filter === "all" && groupedProducts.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setCollapsedProducts(new Set())}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Expand All
              </button>
              <button
                type="button"
                onClick={() => setCollapsedProducts(new Set(groupedProducts.map((g) => g.productName)))}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Minimize All
              </button>
            </>
          )}
          <button
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
        </div>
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
                filter === tab.key ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Filter === "all": Grouped per Product & SKU with Minimize/Expand */}
      {filter === "all" ? (
        <div className="space-y-3">
          {groupedProducts.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 px-5 py-10 text-center text-sm text-slate-500">
              Tidak ada data SKU yang sesuai filter.
            </div>
          ) : (
            groupedProducts.map((grp) => {
              const isCollapsed = collapsedProducts.has(grp.productName);
              return (
                <div key={grp.productName} className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleProduct(grp.productName)}
                    className="w-full px-5 py-3 flex items-center justify-between gap-3 bg-slate-50 hover:bg-slate-100/80 transition-colors text-left"
                  >
                    <div className="flex items-center gap-2.5">
                      {isCollapsed ? (
                        <ChevronRight className="h-4 w-4 text-slate-500" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-slate-500" />
                      )}
                      <span className="font-mono text-xs px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                        {grp.productCode}
                      </span>
                      <span className="font-semibold text-sm text-slate-900">{grp.productName}</span>
                      <span className="text-xs text-slate-500">({grp.items.length} SKU)</span>
                    </div>
                    <span className="text-xs font-semibold text-slate-900 tabular-nums">
                      Total: {grp.totalQty.toLocaleString("id-ID")} pcs
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="overflow-x-auto border-t border-slate-200">
                      <div className="min-w-[680px] text-sm">
                        <div className="grid grid-cols-[minmax(160px,1.5fr)_minmax(140px,1.3fr)_minmax(100px,0.9fr)_minmax(110px,1fr)_minmax(150px,1.1fr)] items-center bg-slate-50/50 text-xs text-slate-500 border-b border-slate-200">
                          <div className="text-center font-medium px-4 py-2.5">SKU</div>
                          <div className="text-center font-medium px-4 py-2.5">Varian</div>
                          <div className="text-center font-medium px-4 py-2.5">Available</div>
                          <div className="text-center font-medium px-4 py-2.5">Status</div>
                          <div className="text-center font-medium px-4 py-2.5">Aksi</div>
                        </div>
                        <div className="divide-y divide-slate-100">
                          {grp.items.map((item) => {
                            const status = getStockStatus(item.available_qty, item.min_stock_threshold);
                            return (
                              <div
                                key={item.variant_id}
                                className="grid grid-cols-[minmax(160px,1.5fr)_minmax(140px,1.3fr)_minmax(100px,0.9fr)_minmax(110px,1fr)_minmax(150px,1.1fr)] items-center hover:bg-slate-50/70"
                              >
                                <div className="px-4 py-2.5 text-center font-mono text-xs font-semibold text-slate-900 min-w-0">
                                  <Link
                                    href={`/inventory/${encodeURIComponent(item.sku)}`}
                                    className="block truncate hover:underline"
                                    title={item.sku}
                                  >
                                    {item.sku}
                                  </Link>
                                </div>
                                <div className="px-4 py-2.5 text-center text-xs text-slate-600 truncate" title={`${item.color} / ${item.size}`}>
                                  {item.color} / {item.size}
                                </div>
                                <div className="px-4 py-2.5 text-center font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                  {item.available_qty} pcs
                                </div>
                                <div className="px-4 py-2.5 text-center">
                                  {status === "out" && (
                                    <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-700 whitespace-nowrap">
                                      Out of Stock
                                    </span>
                                  )}
                                  {status === "low" && (
                                    <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700 whitespace-nowrap">
                                      Low Stock
                                    </span>
                                  )}
                                  {status === "ready" && (
                                    <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 whitespace-nowrap">
                                      Ready
                                    </span>
                                  )}
                                </div>
                                <div className="px-4 py-2.5 text-center flex items-center justify-center gap-2 whitespace-nowrap">
                                  <Link
                                    href={`/inventory/${encodeURIComponent(item.sku)}`}
                                    className="text-xs font-medium text-slate-700 hover:text-slate-900 px-2.5 py-1 rounded border border-slate-200"
                                  >
                                    Detail
                                  </Link>
                                  <Link
                                    href={`/products/qr-labels?sku=${encodeURIComponent(item.sku)}`}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 px-2.5 py-1 rounded border border-slate-200"
                                  >
                                    <Printer className="h-3 w-3" /> QR
                                  </Link>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* Flat view for Ready / Low Stock / Habis */
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="text-center font-medium px-5 py-3">SKU</th>
                  <th className="text-center font-medium px-5 py-3">Produk</th>
                  <th className="text-center font-medium px-5 py-3">Varian</th>
                  <th className="text-center font-medium px-5 py-3">Available</th>
                  <th className="text-center font-medium px-5 py-3">Status</th>
                  <th className="text-center font-medium px-5 py-3">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-slate-500">
                      Tidak ada data SKU yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  paginatedItems.map((item) => {
                    const status = getStockStatus(item.available_qty, item.min_stock_threshold);
                    return (
                      <tr key={item.variant_id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5 text-center font-mono text-xs font-semibold text-slate-900">
                          <Link href={`/inventory/${encodeURIComponent(item.sku)}`} className="hover:underline">
                            {item.sku}
                          </Link>
                        </td>
                        <td className="px-5 py-3.5 text-center text-slate-900 font-medium">{item.product.name}</td>
                        <td className="px-5 py-3.5 text-center text-slate-600">{item.color} / {item.size}</td>
                        <td className="px-5 py-3.5 text-center font-semibold text-slate-900 tabular-nums">
                          {item.available_qty} pcs
                        </td>
                        <td className="px-5 py-3.5 text-center">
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
                        <td className="px-5 py-3.5 text-center space-x-2">
                          <Link
                            href={`/inventory/${encodeURIComponent(item.sku)}`}
                            className="text-xs font-medium text-slate-700 hover:text-slate-900 px-2.5 py-1 rounded border border-slate-200"
                          >
                            Detail
                          </Link>
                          <Link
                            href={`/products/qr-labels?sku=${encodeURIComponent(item.sku)}`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 px-2.5 py-1 rounded border border-slate-200"
                          >
                            <Printer className="h-3 w-3" /> QR
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {filtered.length > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3">
              <p className="text-xs text-slate-500">
                Menampilkan {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, filtered.length)} dari {filtered.length} SKU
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
      )}
    </div>
  );
}
