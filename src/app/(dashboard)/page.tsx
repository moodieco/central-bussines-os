import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  Package,
  QrCode,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { requireUserProfile } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/rbac";

export default async function OverviewPage() {
  const profile = await requireUserProfile();
  const supabase = await createClient();

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayIso = todayStart.toISOString();

  const [{ data: balances }, { data: todayMovements }, { data: recentMovements }] =
    await Promise.all([
      supabase
        .from("product_variants")
        .select(
          "id, sku, color, size, min_stock_threshold, products ( name ), inventory_balances ( available_qty )"
        )
        .eq("is_active", true),
      supabase
        .from("stock_movements")
        .select("type, quantity_delta, user_id")
        .gte("created_at", todayIso),
      supabase
        .from("stock_movements")
        .select(
          "id, type, quantity_delta, created_at, product_variants ( sku ), profiles ( full_name )"
        )
        .order("created_at", { ascending: false })
        .limit(8),
    ]);

  let totalInventory = 0;
  const lowStockList: {
    sku: string;
    name: string;
    variant: string;
    qty: number;
    threshold: number;
  }[] = [];

  for (const row of balances ?? []) {
    const bal = Array.isArray(row.inventory_balances)
      ? row.inventory_balances[0]
      : row.inventory_balances;
    const prod = Array.isArray(row.products) ? row.products[0] : row.products;
    const qty = bal?.available_qty ?? 0;
    totalInventory += qty;

    if (qty <= row.min_stock_threshold) {
      lowStockList.push({
        sku: row.sku,
        name: prod?.name ?? "Produk",
        variant: `${row.color} / ${row.size}`,
        qty,
        threshold: row.min_stock_threshold,
      });
    }
  }

  let stockInToday = 0;
  let stockOutToday = 0;
  let myScansToday = 0;

  for (const m of todayMovements ?? []) {
    if (m.type === "IN") stockInToday += m.quantity_delta;
    if (m.type === "OUT") {
      stockOutToday += Math.abs(m.quantity_delta);
      if (m.user_id === profile.id) {
        myScansToday += Math.abs(m.quantity_delta);
      }
    }
  }

  if (profile.role === "warehouse") {
    return (
      <div className="space-y-6 max-w-xl mx-auto">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Operasional Gudang
          </h1>
          <p className="text-sm text-slate-500">
            Halo, {profile.full_name}. Siap melakukan scanning barang keluar.
          </p>
        </div>

        <Link
          href="/stock-out"
          className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-slate-900 text-white p-8 shadow-sm hover:bg-slate-800 transition-colors text-center"
        >
          <div className="h-14 w-14 rounded-2xl bg-white/10 flex items-center justify-center">
            <QrCode className="h-8 w-8" />
          </div>
          <div>
            <p className="text-lg font-semibold">
              Start Scanning (Quick Outbound)
            </p>
            <p className="text-xs text-slate-300 mt-1">
              Buka kamera HP untuk scan QR produk keluar
            </p>
          </div>
        </Link>

        <div className="grid grid-cols-2 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-xs text-slate-500">Scan Anda Hari Ini</p>
            <p className="text-2xl font-semibold text-slate-900 mt-1">
              {myScansToday} pcs
            </p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-xs text-slate-500">Total Out Hari Ini</p>
            <p className="text-2xl font-semibold text-slate-900 mt-1">
              {stockOutToday} pcs
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Overview</h1>
          <p className="text-sm text-slate-500">
            Ringkasan gudang terpusat · Role:{" "}
            <span className="font-medium text-slate-700">
              {ROLE_LABELS[profile.role]}
            </span>
          </p>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Total Inventory</span>
            <Boxes className="h-4 w-4" />
          </div>
          <p className="text-2xl font-semibold text-slate-900 mt-2">
            {totalInventory.toLocaleString("id-ID")} pcs
          </p>
          <p className="text-xs text-slate-400 mt-1">Seluruh unit siap jual</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Total SKU Aktif</span>
            <Package className="h-4 w-4" />
          </div>
          <p className="text-2xl font-semibold text-slate-900 mt-2">
            {(balances ?? []).length} SKU
          </p>
          <p className="text-xs text-slate-400 mt-1">Varian terdaftar</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-emerald-600">
            <span className="text-xs font-medium">Stock In Today</span>
            <ArrowDownLeft className="h-4 w-4" />
          </div>
          <p className="text-2xl font-semibold text-slate-900 mt-2">
            +{stockInToday.toLocaleString("id-ID")} pcs
          </p>
          <p className="text-xs text-slate-400 mt-1">Barang masuk hari ini</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-amber-600">
            <span className="text-xs font-medium">Stock Out Today</span>
            <ArrowUpRight className="h-4 w-4" />
          </div>
          <p className="text-2xl font-semibold text-slate-900 mt-2">
            -{stockOutToday.toLocaleString("id-ID")} pcs
          </p>
          <p className="text-xs text-slate-400 mt-1">Barang keluar hari ini</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Low Stock Alert */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <h2 className="text-sm font-semibold text-slate-900">
                Stok Perlu Perhatian ({lowStockList.length})
              </h2>
            </div>
            <Link
              href="/inventory"
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Lihat Semua
            </Link>
          </div>
          {lowStockList.length === 0 ? (
            <p className="p-6 text-sm text-slate-500 text-center">
              Semua stok SKU berada di atas batas minimum.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {lowStockList.slice(0, 8).map((item) => (
                <Link
                  key={item.sku}
                  href={`/inventory/${encodeURIComponent(item.sku)}`}
                  className="px-5 py-3 flex items-center justify-between hover:bg-slate-50"
                >
                  <div>
                    <p className="font-mono text-xs font-semibold text-slate-900">
                      {item.sku}
                    </p>
                    <p className="text-xs text-slate-500">
                      {item.name} · {item.variant}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                      item.qty <= 0
                        ? "bg-red-50 text-red-700"
                        : "bg-amber-50 text-amber-700"
                    }`}
                  >
                    {item.qty} pcs
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Recent Activity */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Aktivitas Terbaru
            </h2>
            {profile.role !== "marketer" && (
              <Link
                href="/transactions"
                className="text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Lihat Ledger
              </Link>
            )}
          </div>
          {!recentMovements || recentMovements.length === 0 ? (
            <p className="p-6 text-sm text-slate-500 text-center">
              Belum ada aktivitas pergerakan stok.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentMovements.map((m) => {
                const pv = Array.isArray(m.product_variants)
                  ? m.product_variants[0]
                  : m.product_variants;
                const prof = Array.isArray(m.profiles)
                  ? m.profiles[0]
                  : m.profiles;

                return (
                  <div
                    key={m.id}
                    className="px-5 py-3 flex items-center justify-between"
                  >
                    <div>
                      <p className="text-xs font-medium text-slate-900">
                        <span className="font-mono font-semibold">
                          {pv?.sku ?? "-"}
                        </span>{" "}
                        · {prof?.full_name ?? "-"}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {new Date(m.created_at).toLocaleString("id-ID")}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        m.quantity_delta >= 0
                          ? "text-emerald-600"
                          : "text-amber-600"
                      }`}
                    >
                      {m.quantity_delta >= 0
                        ? `+${m.quantity_delta}`
                        : m.quantity_delta}{" "}
                      pcs
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
