"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, GitCompareArrows, Search } from "lucide-react";
import { PageHeader } from "@/components/kit/page-header";
import { StatCard } from "@/components/kit/stat-card";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export interface ReconciliationRow {
  variant_id: string;
  sku: string;
  product_name: string;
  sales_units: number;
  warehouse_outbound_units: number;
  returned_units: number;
  non_sales_outbound_units: number;
  difference: number;
  status: "MATCHED" | "REQUIRES_INVESTIGATION";
}

export function SalesReconciliationView({
  rows,
  unmatchedOutboundCount,
  salesWithoutOutboundCount,
  nonSalesBreakdown,
}: {
  rows: ReconciliationRow[];
  unmatchedOutboundCount: number;
  salesWithoutOutboundCount: number;
  nonSalesBreakdown: Record<string, number>;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "MATCHED" | "REQUIRES_INVESTIGATION">("ALL");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      if (q && !r.sku.toLowerCase().includes(q) && !r.product_name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [rows, search, statusFilter]);

  const totalSales = filtered.reduce((s, r) => s + r.sales_units, 0);
  const totalOutbound = filtered.reduce((s, r) => s + r.warehouse_outbound_units, 0);
  const totalReturned = filtered.reduce((s, r) => s + r.returned_units, 0);
  const discrepancyCount = filtered.filter((r) => r.status === "REQUIRES_INVESTIGATION").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales vs Warehouse Reconciliation"
        description="Perbandingan unit terjual dengan pengeluaran stok Warehouse khusus penjualan (non-penjualan seperti pemakaian internal & rusak dipisahkan)."
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Units Sold"
          value={`${totalSales.toLocaleString("id-ID")} pcs`}
          hint={`${salesWithoutOutboundCount} order tanpa ref outbound`}
          icon={<GitCompareArrows className="h-4 w-4" />}
        />
        <StatCard
          label="Warehouse Sales Outbound"
          value={`${totalOutbound.toLocaleString("id-ID")} pcs`}
          hint={`${unmatchedOutboundCount} outbound belum tertaut order`}
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
        <StatCard
          label="Returned Units"
          value={`${totalReturned.toLocaleString("id-ID")} pcs`}
          hint="Retur penjualan masuk kembali"
          icon={<GitCompareArrows className="h-4 w-4" />}
        />
        <StatCard
          label="Requires Investigation"
          value={`${discrepancyCount} SKU`}
          hint={discrepancyCount === 0 ? "Semua SKU cocok (Matched)" : "Selisih antara Sales & Outbound"}
          icon={<AlertTriangle className="h-4 w-4" />}
        />
      </div>

      {/* Non-sales outbound separation strip */}
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-medium text-muted-foreground">
          Pengeluaran Non-Penjualan (Dipisahkan dari Rekonsiliasi):
        </span>
        <div className="flex flex-wrap gap-2 text-xs tabular-nums">
          {Object.entries(nonSalesBreakdown).length === 0 ? (
            <span className="text-muted-foreground">0 pcs</span>
          ) : (
            Object.entries(nonSalesBreakdown).map(([cat, qty]) => (
              <Badge key={cat} variant="secondary">
                {cat}: {qty} pcs
              </Badge>
            ))
          )}
        </div>
      </Card>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari produk atau SKU..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-input bg-card text-xs"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as "ALL" | "MATCHED" | "REQUIRES_INVESTIGATION")
          }
          className="rounded-lg border border-input bg-card px-3 py-1.5 text-xs"
        >
          <option value="ALL">Semua Status</option>
          <option value="MATCHED">Matched</option>
          <option value="REQUIRES_INVESTIGATION">Requires Investigation</option>
        </select>
      </div>

      <Card className="overflow-hidden">
        <CardHeader className="border-b border-border/70 pb-3.5">
          <CardTitle className="text-sm">Rekonsiliasi Per SKU</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>SKU</TableHead>
                <TableHead>Produk</TableHead>
                <TableHead className="text-right">Sales</TableHead>
                <TableHead className="text-right">Warehouse Outbound</TableHead>
                <TableHead className="text-right">Selisih</TableHead>
                <TableHead className="text-right">Retur</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center text-xs text-muted-foreground">
                    Belum ada data penjualan atau outbound untuk direkonsiliasi.
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((r) => (
                  <TableRow key={r.variant_id}>
                    <TableCell className="font-mono text-xs font-semibold">
                      {r.sku}
                    </TableCell>
                    <TableCell className="text-xs font-medium text-foreground">
                      {r.product_name}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">
                      {r.sales_units} units
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">
                      {r.warehouse_outbound_units} units
                    </TableCell>
                    <TableCell className="text-right text-xs font-semibold tabular-nums">
                      <span
                        className={
                          r.difference === 0 ? "text-success" : "text-destructive"
                        }
                      >
                        {r.difference > 0 ? `+${r.difference}` : r.difference}
                      </span>
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                      {r.returned_units} units
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={r.status === "MATCHED" ? "success" : "destructive"}
                      >
                        {r.status === "MATCHED" ? "Matched" : "Requires Investigation"}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
